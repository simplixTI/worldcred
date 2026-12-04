import Link from "next/link";
import Image from "next/image";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { getSession, homeFor } from "@/lib/auth";
import { Simulator } from "@/components/landing/simulator";
import { LeadForm } from "@/components/landing/lead-form";
import { CreditoProvider } from "@/components/landing/credito-context";
import { Stagger, Item } from "@/components/motion";
import { getCardSettings } from "@/lib/services/card";
import { getLoanSettings } from "@/lib/services/loan";
import { Zap, ShieldCheck, Smartphone, CreditCard, FileCheck2, BadgeCheck, QrCode, MessageSquareText } from "lucide-react";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "WorldCred · Crédito PJ com Pix na conta",
  description: "Crédito para empresas: simule, aceite pelo celular e receba via Pix. Parcelas fixas pela Tabela Price, CET transparente e portal para acompanhar tudo.",
};

export default async function Landing({ searchParams }: { searchParams: Promise<{ ref?: string; valor?: string; prazo?: string }> }) {
  const sp = await searchParams;
  const supabase = await createClient();
  const [session, loan, cardCfg, agent] = await Promise.all([
    getSession().catch(() => null),
    getLoanSettings(),
    getCardSettings().catch(() => null),
    sp.ref ? (async () => { const r = await supabase.rpc("wc_public_agent_name", { p_slug: sp.ref }); return (r.data as string | null) ?? null; })().catch(() => null) : Promise.resolve(null),
  ]);
  const cardLive = !!cardCfg?.live;
  const fmtK = (c: number) => `R$ ${Math.round(c / 100).toLocaleString("pt-BR")}`;

  const valorInicial = Number(sp.valor) || 200000;
  const prazoInicial = Number(sp.prazo) || 10;

  return (
    // O provedor envolve a página inteira: o simulador do topo e o formulário de
    // contato lá embaixo precisam do mesmo valor e prazo.
    <CreditoProvider limits={loan} initialPrincipal={valorInicial} initialTerm={prazoInicial}>
    <div className="min-h-dvh bg-bg">
      <header className="absolute inset-x-0 top-0 z-20">
        <div className="mx-auto max-w-6xl px-4 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center" aria-label="WorldCred"><Image src="/logo-wc-white.png" alt="WorldCred" width={229} height={40} priority className="h-10 w-auto" /></Link>
          <nav className="hidden md:flex items-center gap-6 text-sm text-white/80">
            <a href="#como-funciona" className="hover:text-white">Como funciona</a>
            <a href="#transparencia" className="hover:text-white">Transparência</a>
            <a href="#perguntas" className="hover:text-white">Perguntas</a>
          </nav>
          <Link href={session ? homeFor(session.role) : "/entrar"} className="btn bg-white/10 text-white ring-1 ring-white/20 hover:bg-white/20 !py-2">{session ? "Meu portal" : "Entrar"}</Link>
        </div>
      </header>

      <section className="brand-mesh text-white relative overflow-hidden pt-28 pb-16 md:pb-24">
        <div aria-hidden className="absolute -left-48 -top-48 w-[720px] h-[720px]"><span className="orbit inset-0" /><span className="orbit inset-20" style={{ animationDuration: "26s", animationDirection: "reverse" }} /><span className="orbit inset-40" style={{ animationDuration: "16s" }} /></div>
        <div className="mx-auto max-w-6xl px-4 grid lg:grid-cols-[1.05fr_1fr] gap-10 items-center relative">
          <div>
            {agent && <div className="rise inline-flex items-center gap-2 rounded-full bg-white/10 ring-1 ring-white/20 px-3 py-1 text-xs mb-5"><BadgeCheck size={14} className="text-green-bright" /> Indicação de {agent}</div>}
            <h1 className="rise rise-d1 text-4xl md:text-6xl font-extrabold leading-[1.02] tracking-tight">Crédito de {fmtK(loan.min_cents)} a {fmtK(loan.max_cents)}, <span className="text-green-bright">com Pix na conta</span>.</h1>
            <p className="rise rise-d2 mt-5 text-white/75 text-lg md:text-xl leading-relaxed max-w-xl">Capital de giro para a sua empresa. Escolha o valor, arraste o prazo de {loan.min_term} a {loan.max_term} vezes e veja a parcela na hora. Depois do cadastro, pague em prestações via Pix ou no cartão, com custo menor.</p>
            <div className="rise rise-d3 mt-7 flex flex-wrap gap-3">
              <Link href={sp.ref ? `/cadastro?ref=${encodeURIComponent(sp.ref)}` : "/cadastro"} className="btn-green !px-6 !py-3 text-base">Quero crédito</Link>
              <a href="#como-funciona" className="btn bg-white/10 text-white ring-1 ring-white/20 hover:bg-white/20 !px-6 !py-3 text-base">Como funciona</a>
            </div>
            <ul className="rise rise-d4 mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-white/70">
              <li className="flex items-center gap-2"><Zap size={16} className="text-green-bright" /> Dinheiro via Pix</li>
              <li className="flex items-center gap-2"><ShieldCheck size={16} className="text-green-bright" /> CET transparente</li>
              <li className="flex items-center gap-2"><Smartphone size={16} className="text-green-bright" /> Tudo pelo celular</li>
            </ul>
          </div>
          <div className="rise rise-d2 text-ink"><Simulator limits={loan} rate={loan.monthly_rate} refSlug={sp.ref ?? ""} /></div>
        </div>
      </section>

      <section id="como-funciona" className="mx-auto max-w-6xl px-4 py-16 md:py-24">
        <h2 className="text-3xl md:text-4xl font-extrabold text-navy max-w-2xl">Do pedido ao Pix, em quatro passos.</h2>
        <p className="text-muted mt-3 max-w-2xl text-lg">Sem papelada e sem fila. Você acompanha cada etapa pelo portal.</p>
        <Stagger className="mt-10 grid md:grid-cols-4 gap-4">
          {[
            { Icon: MessageSquareText, t: "Você se cadastra", d: "Escolhe valor e prazo, informa seus dados e o ID de quem indicou você. Três minutos." },
            { Icon: FileCheck2, t: "Escolhe como pagar", d: "Prestações via Pix, que passam por aprovação, ou cartão de crédito, com custo menor e sem análise." },
            { Icon: QrCode, t: "Recebe via Pix", d: "Aprovado, o dinheiro cai na chave Pix cadastrada." },
            { Icon: Smartphone, t: "Paga sem complicação", d: "Prestações por QR Code Pix com baixa automática; no cartão, só a fatura." },
          ].map((s, i) => (
            <Item key={s.t}>
              <div className="card p-6 h-full relative overflow-hidden group hover:-translate-y-1 transition-transform duration-300 [transition-timing-function:cubic-bezier(0.16,1,0.3,1)]">
                <span className="absolute right-4 top-4 text-6xl font-extrabold text-navy/5 tabular-nums select-none" aria-hidden>{i + 1}</span>
                <span className="grid place-items-center w-11 h-11 rounded-xl bg-green-soft text-green mb-4 transition-transform duration-300 group-hover:scale-110"><s.Icon size={20} /></span>
                <h3 className="font-bold text-navy text-lg">{s.t}</h3>
                <p className="text-sm text-muted mt-1.5 leading-relaxed">{s.d}</p>
              </div>
            </Item>
          ))}
        </Stagger>
      </section>

      <section id="transparencia" className="bg-navy text-white">
        <div className="mx-auto max-w-6xl px-4 py-16 md:py-24 grid lg:grid-cols-2 gap-10 items-center">
          <div>
            <h2 className="text-3xl md:text-4xl font-extrabold">Crédito PJ com conta aberta.</h2>
            <p className="text-white/70 mt-4 text-lg leading-relaxed">Crédito para empresas, com parcelas fixas calculadas pela <b className="text-white">Tabela Price</b>: o valor da prestação não muda do primeiro ao último mês. O Custo Efetivo Total aparece na simulação e na proposta, antes de qualquer aceite, e não há tarifa de abertura nem cobrança escondida. As condições ficam congeladas no contrato: mudanças futuras de taxa não afetam operações já assinadas.</p>
            <ul className="mt-6 space-y-3 text-white/85">
              {["Parcela fixa pela Tabela Price, do começo ao fim", "Valor líquido, total e CET antes de aceitar", "Lembrete no WhatsApp com o QR do Pix, um dia antes do vencimento", "Dados protegidos: documentos e chave Pix mascarados no sistema"].map((t) => (
                <li key={t} className="flex items-start gap-3"><BadgeCheck size={18} className="text-green-bright shrink-0 mt-0.5" /> <span>{t}</span></li>
              ))}
            </ul>
          </div>
          <div className="card text-ink p-6 md:p-8">
            <div className="flex items-center gap-3 mb-4"><span className="grid place-items-center w-11 h-11 rounded-xl bg-navy/10 text-navy"><CreditCard size={20} /></span><div><h3 className="font-bold text-navy text-lg">Crédito com o cartão</h3><span className={`badge ${cardLive ? "bg-green-soft text-green" : "bg-warn-soft text-warn"}`}>{cardLive ? "disponível" : "em breve"}</span></div></div>
            <p className="text-muted leading-relaxed">Use o limite do cartão da empresa e receba o valor via Pix, pagando na fatura. O pagamento é processado pelo Mercado Pago: os dados do cartão nunca passam pela WorldCred.</p>
            <Link href={sp.ref ? `/cadastro?ref=${encodeURIComponent(sp.ref)}` : "/cadastro"} className="btn-outline mt-5">{cardLive ? "Simular com o cartão" : "Avise-me quando lançar"}</Link>
          </div>
        </div>
      </section>

      <section id="quero-credito" className="mx-auto max-w-6xl px-4 py-16 md:py-24">
        <h2 className="text-3xl md:text-4xl font-extrabold text-navy max-w-2xl">Escolha como quer o seu crédito.</h2>
        <p className="text-muted mt-3 max-w-2xl text-lg">O cadastro leva três minutos. Se alguém indicou você, tenha o ID do agente em mãos.</p>
        <div className="mt-8 grid md:grid-cols-2 gap-4">
          <div className="card p-6 md:p-8 border-green/40 relative overflow-hidden">
            <span className="badge bg-green-soft text-green">disponível agora</span>
            <h3 className="text-2xl font-extrabold text-navy mt-3">Prestações via Pix</h3>
            <p className="text-muted mt-2 leading-relaxed">De {fmtK(loan.min_cents)} a {fmtK(loan.max_cents)}, de {loan.min_term} a {loan.max_term} parcelas fixas calculadas pela Tabela Price. Dinheiro na chave Pix da empresa depois da aprovação.</p>
            <ul className="mt-4 space-y-1.5 text-sm text-ink">{["Parcelas fixas, sem surpresa", "CET mostrado antes de aceitar", "Pague cada parcela por QR Code Pix"].map((t) => <li key={t} className="flex items-center gap-2"><BadgeCheck size={16} className="text-green" />{t}</li>)}</ul>
            <Link href={sp.ref ? `/cadastro?ref=${encodeURIComponent(sp.ref)}` : "/cadastro"} className="btn-green w-full mt-6 !py-3 text-base">Quero crédito padrão</Link>
          </div>
          <div className="card p-6 md:p-8 relative overflow-hidden">
            <span className={`badge ${cardLive ? "bg-green-soft text-green" : "bg-warn-soft text-warn"}`}>{cardLive ? "disponível agora" : "em breve"}</span>
            <h3 className="text-2xl font-extrabold text-navy mt-3">Crédito com o cartão</h3>
            <p className="text-muted mt-2 leading-relaxed">Use o limite do cartão, receba o valor via Pix e pague na fatura. Custo menor que o das prestações, sem análise de crédito e sem cobrança mensal; o cartão é digitado só no Mercado Pago.</p>
            <ul className="mt-4 space-y-1.5 text-sm text-ink">{["Custo menor que o das prestações", "Paga na fatura: sem parcelas Pix", "Cartão digitado só no Mercado Pago"].map((t) => <li key={t} className="flex items-center gap-2"><CreditCard size={16} className="text-navy/60" />{t}</li>)}</ul>
            <Link href={sp.ref ? `/cadastro?ref=${encodeURIComponent(sp.ref)}` : "/cadastro"} className={`${cardLive ? "btn-green" : "btn-outline"} w-full mt-6 !py-3 text-base`}>{cardLive ? "Quero com o cartão" : "Cadastrar e ser avisado"}</Link>
          </div>
        </div>
      </section>

      <section id="falar" className="bg-bg">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-16 md:grid-cols-[1fr_minmax(0,560px)] md:py-24">
          <div className="self-center">
            <h2 className="max-w-md text-3xl font-extrabold text-navy md:text-4xl">
              Prefere falar com alguém antes?
            </h2>
            <p className="mt-3 max-w-md text-lg text-muted">
              Deixe seu contato que um consultor liga para você. A gente entende seu caso e monta a
              condição junto com você — sem criar conta agora.
            </p>
            <ul className="mt-6 space-y-2 text-sm text-ink">
              {[
                "Ligação de um consultor, não robô",
                "Condição montada para o seu caso",
                "Se preferir, você mesmo se cadastra e resolve em três minutos",
              ].map((t) => (
                <li key={t} className="flex items-center gap-2">
                  <BadgeCheck size={16} className="text-green" />
                  {t}
                </li>
              ))}
            </ul>
          </div>
          <LeadForm refSlug={sp.ref ?? ""} />
        </div>
      </section>

      <section id="perguntas" className="mx-auto max-w-3xl px-4 pb-20">
        <h2 className="text-2xl md:text-3xl font-extrabold text-navy mb-6">Perguntas frequentes</h2>
        <div className="space-y-3">
          {[
            ["Preciso de conta em banco?", "Precisa de uma chave Pix em nome do titular cadastrado. O dinheiro é enviado para ela e a titularidade é conferida antes do envio."],
            ["Quanto tempo leva?", "A simulação é imediata. Depois do aceite e da aprovação, o Pix é enviado e você recebe a confirmação no portal."],
            ["Como pago as parcelas?", "No portal, cada parcela tem um QR Code Pix e o código copia e cola. Assim que o banco confirma, a parcela é baixada automaticamente e o recibo aparece."],
            ["E se eu atrasar?", "Você recebe no WhatsApp o QR Code do Pix da parcela, com aviso um dia antes, no dia e dois dias depois do vencimento. Se já pagou e ainda aparece em aberto, use o botão “Já paguei” que a cobrança pausa enquanto conferimos."],
            ["Quem é o credor?", "World Serviços de Crédito LTDA, CNPJ 35.850.108/0001-58. Todas as condições aparecem na proposta e ficam registradas no seu contrato."],
          ].map(([q, a]) => (
            <details key={q} className="card p-5 group"><summary className="cursor-pointer font-semibold text-navy list-none flex items-center justify-between">{q}<span className="text-green transition-transform group-open:rotate-45 text-xl leading-none">+</span></summary><p className="text-muted mt-3 leading-relaxed">{a}</p></details>
          ))}
        </div>
      </section>

      <footer className="border-t border-line">
        <div className="mx-auto max-w-6xl px-4 py-8 flex flex-col md:flex-row items-center justify-between gap-3 text-xs text-muted">
          <Image src="/logo-wc.png" alt="WorldCred" width={183} height={32} className="h-8 w-auto" />
          <span>World Serviços de Crédito LTDA · CNPJ 35.850.108/0001-58</span>
          <Link href="/entrar" className="underline">Área do agente e do cliente</Link>
        </div>
      </footer>
    </div>
    </CreditoProvider>
  );
}
