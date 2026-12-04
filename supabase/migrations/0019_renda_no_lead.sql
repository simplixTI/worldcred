-- O lead chega antes de virar cliente, mas a pergunta da triagem é a mesma:
-- de onde vem a renda e há quanto tempo. Sem isso no lead, a priorização só
-- podia olhar o nome e o valor pedido.

alter table public.leads
  add column if not exists income_source text,
  add column if not exists income_cnpj text,
  add column if not exists income_company text,
  add column if not exists employment_months int,
  add column if not exists gross_income_cents bigint;

comment on column public.leads.income_source is
  'clt | pj | autonomo | empresario | aposentado | outro — mesmo vocabulário de customers';
comment on column public.leads.employment_months is 'Há quantos meses tem essa renda';

do $$ begin
  alter table public.leads
    add constraint leads_income_source_chk check (
      income_source is null
      or income_source in ('clt', 'pj', 'autonomo', 'empresario', 'aposentado', 'outro')
    );
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.leads
    add constraint leads_income_sane_chk check (
      (employment_months is null or employment_months between 0 and 960)
      and (gross_income_cents is null or gross_income_cents >= 0)
      and (income_cnpj is null or income_cnpj ~ '^[0-9]{14}$')
    );
exception when duplicate_object then null; end $$;

-- A assinatura ganha a renda. Parâmetros novos com default nulo manteriam duas
-- funções com nomes iguais e tornariam a chamada de 8 argumentos ambígua, então
-- a antiga sai antes. O corpo é o mesmo de sempre: limite diário, auto-atribuição
-- pelo link do agente e conversão imediata quando há indicação.
drop function if exists public.wc_create_lead(text, text, text, text, text, bigint, integer, text);

create or replace function public.wc_create_lead(
  p_full_name text,
  p_cpf text,
  p_cpf_hash text,
  p_phone text,
  p_email text,
  p_amount_cents bigint,
  p_term_months integer,
  p_ref text default null,
  p_income_source text default null,
  p_income_cnpj text default null,
  p_income_company text default null,
  p_employment_months int default null,
  p_gross_income_cents bigint default null
) returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare v_agent uuid; v_lead public.leads; v_customer uuid; v_reused boolean;
begin
  if length(p_cpf) <> 11 or length(trim(p_full_name)) < 5 or length(p_phone) < 12 then
    raise exception 'dados inválidos';
  end if;
  if (select count(*) from public.leads where cpf_hash = p_cpf_hash and created_at > now() - interval '1 day') >= 3 then
    raise exception 'já recebemos sua solicitação; aguarde o contato';
  end if;
  if p_ref is not null then
    select id into v_agent from public.profiles where referral_slug = lower(p_ref) and role = 'agent' and active;
  end if;

  insert into public.leads (full_name, cpf, cpf_hash, phone, email, amount_cents, term_months,
                            source_slug, source_agent, status, assigned_to,
                            income_source, income_cnpj, income_company,
                            employment_months, gross_income_cents)
  values (trim(p_full_name), p_cpf, p_cpf_hash, p_phone, nullif(trim(p_email), ''),
          p_amount_cents, p_term_months, p_ref, v_agent,
          (case when v_agent is null then 'new' else 'assigned' end)::public.lead_status, v_agent,
          nullif(p_income_source, ''), nullif(p_income_cnpj, ''), nullif(p_income_company, ''),
          p_employment_months, p_gross_income_cents)
  returning * into v_lead;

  if v_agent is not null then
    select customer_id, reused into v_customer, v_reused
      from public.wc_find_or_link_customer(trim(p_full_name), p_cpf, p_cpf_hash, p_phone,
                                           nullif(trim(p_email), ''), v_agent);
    update public.leads set status = 'converted', customer_id = v_customer where id = v_lead.id;

    -- a renda veio no lead: leva junto para o cadastro, senão o dado morre aqui
    if v_customer is not null and p_income_source is not null then
      update public.customers set
        income_source = coalesce(income_source, nullif(p_income_source, '')),
        income_cnpj = coalesce(income_cnpj, nullif(p_income_cnpj, '')),
        income_company = coalesce(income_company, nullif(p_income_company, '')),
        employment_months = coalesce(employment_months, p_employment_months),
        gross_income_cents = coalesce(gross_income_cents, p_gross_income_cents),
        income_updated_at = coalesce(income_updated_at, now())
      where id = v_customer;
    end if;
  end if;

  perform public.wc_audit('lead.create', 'leads', v_lead.id::text, null,
    jsonb_build_object('source', p_ref, 'auto_agent', v_agent, 'income_source', p_income_source));
  return jsonb_build_object('lead_id', v_lead.id, 'customer_id', v_customer, 'agent_id', v_agent);
end $function$;

grant execute on function public.wc_create_lead(text, text, text, text, text, bigint, integer, text, text, text, text, int, bigint)
  to anon, authenticated;
