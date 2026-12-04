-- Capacidade de pagamento do cliente, colhida no cadastro pelo link do agente.
-- É o que a análise precisa para decidir valor e taxa: de onde vem o dinheiro,
-- há quanto tempo, e quanto é.

alter table public.customers
  add column if not exists income_source text,
  add column if not exists income_cnpj text,
  add column if not exists income_company text,
  add column if not exists employment_months int,
  add column if not exists gross_income_cents bigint,
  add column if not exists income_updated_at timestamptz;

comment on column public.customers.income_source is
  'clt | pj | autonomo | empresario | aposentado | outro';
comment on column public.customers.income_cnpj is
  'CNPJ da fonte pagadora, só dígitos. Em PJ é a empresa do próprio cliente.';
comment on column public.customers.income_company is 'Razão social ou nome da fonte pagadora';
comment on column public.customers.employment_months is 'Há quantos meses tem essa renda';
comment on column public.customers.gross_income_cents is 'Renda bruta mensal declarada';
comment on column public.customers.income_updated_at is
  'Quando a renda foi declarada. Renda velha não serve para decidir crédito novo.';

do $$ begin
  alter table public.customers
    add constraint customers_income_source_chk check (
      income_source is null
      or income_source in ('clt', 'pj', 'autonomo', 'empresario', 'aposentado', 'outro')
    );
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.customers
    add constraint customers_income_sane_chk check (
      (employment_months is null or employment_months between 0 and 960)
      and (gross_income_cents is null or gross_income_cents >= 0)
      and (income_cnpj is null or income_cnpj ~ '^[0-9]{14}$')
    );
exception when duplicate_object then null; end $$;

create index if not exists customers_income_idx on public.customers (income_source, gross_income_cents);
