-- Carteira legada: as 4 modalidades que a operação já pratica na planilha
--   parcela     tabela Price com parcela fixa (o que o sistema já fazia)
--   juros       rolagem: paga só o juros no mês, o principal fica em aberto sem prazo
--   acordo      abatimento fixo mensal, sem juros
--   reativacao   dívida renegociada em parcelas fixas, sem juros
-- Um contrato pode substituir outro (renegociação): replaces_contract_id encadeia as etapas.

do $$ begin
  create type public.contract_kind as enum ('parcela', 'juros', 'acordo', 'reativacao');
exception when duplicate_object then null; end $$;

alter table public.contracts
  add column if not exists kind public.contract_kind not null default 'parcela',
  add column if not exists origin text not null default 'sistema',
  add column if not exists outstanding_cents bigint,
  add column if not exists replaces_contract_id uuid references public.contracts(id),
  add column if not exists responsible_name text,
  add column if not exists partner_split text,
  add column if not exists commission_rate numeric(6, 4),
  add column if not exists legacy_ref jsonb;

comment on column public.contracts.outstanding_cents is
  'Saldo devedor de principal. Em juros/acordo é a fonte da verdade; em parcela espelha o saldo da Price.';
comment on column public.contracts.origin is 'sistema | planilha';
comment on column public.contracts.responsible_name is 'Coluna RESP da planilha, até existir profile do agente';
comment on column public.contracts.partner_split is 'Coluna SOCIO da planilha (D/RF/FP, BRT, M…)';
comment on column public.contracts.commission_rate is
  'Fração do juros recebido que vira comissão; nulo usa settings.commission.rate_of_interest';
comment on column public.contracts.replaces_contract_id is
  'Etapa anterior que este contrato renegociou. A anterior sai da carteira viva.';

alter table public.contracts alter column proposal_id drop not null;
alter table public.contracts alter column term_months drop not null;

do $$ begin
  alter table public.contracts
    add constraint contracts_origin_chk check (origin in ('sistema', 'planilha'));
exception when duplicate_object then null; end $$;

-- Rolagem de juros não tem prazo; as outras modalidades têm.
do $$ begin
  alter table public.contracts
    add constraint contracts_term_chk check (kind = 'juros' or term_months is not null);
exception when duplicate_object then null; end $$;

create index if not exists contracts_kind_idx on public.contracts (kind, status);
create index if not exists contracts_responsible_idx on public.contracts (responsible_name);
create index if not exists contracts_replaces_idx on public.contracts (replaces_contract_id);

-- Cliente importado da planilha pode não ter CPF (15 dos 28 não têm).
alter table public.customers alter column cpf drop not null;
alter table public.customers alter column cpf_hash drop not null;

alter table public.customers
  add column if not exists nickname text,
  add column if not exists document_rg text,
  add column if not exists address text,
  add column if not exists origin text not null default 'sistema',
  add column if not exists legacy_ref jsonb;

comment on column public.customers.nickname is 'Apelido da ficha (é como a operação chama o cliente)';

do $$ begin
  alter table public.customers
    add constraint customers_origin_chk check (origin in ('sistema', 'planilha'));
exception when duplicate_object then null; end $$;

create index if not exists customers_nickname_idx on public.customers (nickname);

-- Parcela importada com histórico: a ficha só tem a data de vencimento, não a data
-- do pagamento. imported_paid marca que paid_at é o vencimento, não a baixa real.
alter table public.installments
  add column if not exists imported boolean not null default false,
  add column if not exists imported_note text;

comment on column public.installments.imported_note is
  'Status original da ficha quando não era PAGO/vazio: PULOU, FALTA 2000…';

-- -------------------------------------------------------------- comissão
insert into public.settings (key, value) values
  ('commission', '{"rate_of_interest": 0, "base": "interest_received"}')
on conflict (key) do nothing;

-- Comissão calculada ao vivo: muda a taxa em settings e todo o histórico se ajusta.
-- Não materializa para não guardar número velho enquanto a regra não está fechada.
create or replace view public.commission_ledger with (security_invoker = true) as
select
  i.id                                             as installment_id,
  c.id                                             as contract_id,
  c.customer_id,
  c.responsible_name,
  c.partner_split,
  c.kind,
  i.due_date,
  i.paid_at,
  i.interest_cents,
  -- recebimento parcial comissiona só a fração que entrou
  case when i.amount_cents > 0
       then (i.interest_cents * i.paid_cents) / i.amount_cents
       else 0 end                                  as interest_received_cents,
  coalesce(c.commission_rate,
           (select (value ->> 'rate_of_interest')::numeric
              from public.settings where key = 'commission'), 0) as rate,
  floor(
    (case when i.amount_cents > 0
          then (i.interest_cents * i.paid_cents) / i.amount_cents
          else 0 end)
    * coalesce(c.commission_rate,
               (select (value ->> 'rate_of_interest')::numeric
                  from public.settings where key = 'commission'), 0)
  )::bigint                                        as commission_cents
from public.installments i
join public.contracts c on c.id = i.contract_id
where i.paid_cents > 0;

comment on view public.commission_ledger is
  'Comissão por parcela recebida = juros recebido x taxa (contrato, ou settings.commission).';

grant select on public.commission_ledger to authenticated;

-- -------------------------------------------------------------- visão da carteira
-- Uma linha por contrato vigente, com o que o gestor precisa ver: saldo, atraso,
-- próxima cobrança. Verde x vermelho no painel sai daqui (atrasadas > 0).
create or replace view public.portfolio_overview with (security_invoker = true) as
with inst as (
  select
    contract_id,
    count(*)                                                                as parcelas,
    count(*) filter (where status = 'paid')                                  as pagas,
    count(*) filter (where status in ('open', 'partial')
                       and due_date < public.sp_today())                     as atrasadas,
    coalesce(sum(amount_cents - paid_cents)
             filter (where status in ('open', 'partial')
                      and due_date < public.sp_today()), 0)                  as atraso_cents,
    count(*) filter (where status in ('open', 'partial')
                       and due_date >= public.sp_today())                    as a_vencer,
    coalesce(sum(amount_cents - paid_cents)
             filter (where status in ('open', 'partial')), 0)                as aberto_cents,
    coalesce(sum(paid_cents), 0)                                             as recebido_cents,
    coalesce(sum((interest_cents * paid_cents) / nullif(amount_cents, 0)), 0) as juros_recebido_cents,
    min(due_date) filter (where status in ('open', 'partial'))                as proximo_venc
  from public.installments
  group by contract_id
)
select
  c.id,
  c.number,
  c.kind,
  c.status,
  c.origin,
  c.responsible_name,
  c.partner_split,
  c.monthly_rate,
  c.principal_cents,
  coalesce(c.outstanding_cents, 0)        as saldo_devedor_cents,
  cu.id                                   as customer_id,
  coalesce(cu.nickname, cu.full_name)     as cliente,
  cu.phone,
  cu.cpf,
  coalesce(i.parcelas, 0)                 as parcelas,
  coalesce(i.pagas, 0)                    as pagas,
  coalesce(i.atrasadas, 0)                as atrasadas,
  coalesce(i.atraso_cents, 0)             as atraso_cents,
  coalesce(i.a_vencer, 0)                 as a_vencer,
  coalesce(i.aberto_cents, 0)             as aberto_cents,
  coalesce(i.recebido_cents, 0)           as recebido_cents,
  coalesce(i.juros_recebido_cents, 0)::bigint as juros_recebido_cents,
  i.proximo_venc,
  case
    when c.status = 'settled'           then 'quitado'
    when coalesce(i.atrasadas, 0) > 0   then 'atrasado'
    when i.proximo_venc is not null     then 'em dia'
    else 'sem cobranca'
  end                                     as situacao
from public.contracts c
join public.customers cu on cu.id = c.customer_id
left join inst i on i.contract_id = c.id
-- etapa superada por uma renegociação sai da carteira viva
where not exists (select 1 from public.contracts n where n.replaces_contract_id = c.id);

comment on view public.portfolio_overview is
  'Carteira por contrato: saldo, atraso e próxima cobrança. situacao = em dia | atrasado | quitado.';

grant select on public.portfolio_overview to authenticated;
