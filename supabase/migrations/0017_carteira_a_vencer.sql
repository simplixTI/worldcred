-- Amarelo na carteira: "a vencer" é o estado em que ainda dá para agir antes de
-- virar vermelho. Verde = em dia e sem nada perto; amarelo = vence dentro da
-- janela de alerta, hora de mandar o QR e ligar; vermelho = já passou.
--
-- A janela é configurável porque o ritmo de cada operação é diferente: numa
-- carteira de rolagem mensal 5 dias é bastante, numa quinzenal pode ser 2.

insert into public.settings (key, value) values
  ('portfolio', '{"alert_days": 5}')
on conflict (key) do nothing;

create or replace view public.portfolio_overview with (security_invoker = true) as
with recursive cadeia as (
  select c.id as vigente_id, c.id as etapa_id
    from public.contracts c
   where not exists (select 1 from public.contracts n where n.replaces_contract_id = c.id)
  union all
  select ca.vigente_id, anterior.id
    from cadeia ca
    join public.contracts atual on atual.id = ca.etapa_id
    join public.contracts anterior on anterior.id = atual.replaces_contract_id
),
-- dinheiro: a cadeia inteira de renegociações sobe para o contrato vigente
historico as (
  select
    ca.vigente_id                                                                  as contract_id,
    coalesce(sum(i.paid_cents), 0)                                                 as recebido_cents,
    coalesce(sum((i.interest_cents * i.paid_cents) / nullif(i.amount_cents, 0)), 0) as juros_recebido_cents
  from cadeia ca
  join public.installments i on i.contract_id = ca.etapa_id
  group by ca.vigente_id
),
-- parcelas e atraso: só o contrato vigente
vivo as (
  select
    contract_id,
    count(*)                                                                 as parcelas,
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
    min(due_date) filter (where status in ('open', 'partial'))               as proximo_venc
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
  coalesce(c.outstanding_cents, 0)              as saldo_devedor_cents,
  cu.id                                         as customer_id,
  coalesce(cu.nickname, cu.full_name)           as cliente,
  cu.phone,
  cu.cpf,
  coalesce(v.parcelas, 0)                       as parcelas,
  coalesce(v.pagas, 0)                          as pagas,
  coalesce(v.atrasadas, 0)                      as atrasadas,
  coalesce(v.atraso_cents, 0)                   as atraso_cents,
  coalesce(v.a_vencer, 0)                       as a_vencer,
  coalesce(v.aberto_cents, 0)                   as aberto_cents,
  coalesce(h.recebido_cents, 0)                 as recebido_cents,
  coalesce(h.juros_recebido_cents, 0)::bigint   as juros_recebido_cents,
  v.proximo_venc,
  case
    when c.status = 'settled'           then 'quitado'
    when coalesce(v.atrasadas, 0) > 0   then 'atrasado'
    when v.proximo_venc is not null
     and v.proximo_venc <= public.sp_today()
       + coalesce((select (value ->> 'alert_days')::int from public.settings where key = 'portfolio'), 5)
                                        then 'a vencer'
    when v.proximo_venc is not null     then 'em dia'
    else 'sem cobranca'
  end                                           as situacao,
  -- coluna nova vai no fim: create or replace view não aceita inserir no meio.
  -- Dias até a próxima cobrança; negativo quer dizer que já passou.
  (v.proximo_venc - public.sp_today())          as dias_para_vencer
from public.contracts c
join public.customers cu on cu.id = c.customer_id
left join vivo v on v.contract_id = c.id
left join historico h on h.contract_id = c.id
where not exists (select 1 from public.contracts n where n.replaces_contract_id = c.id);

comment on view public.portfolio_overview is
  'Carteira por contrato vigente. situacao: atrasado | a vencer (dentro da janela de alerta) | em dia | quitado | sem cobranca.';

grant select on public.portfolio_overview to authenticated;
