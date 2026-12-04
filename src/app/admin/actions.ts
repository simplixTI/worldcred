"use server";
import { revalidatePath } from "next/cache";
import { assertRole } from "@/lib/auth";
import { adminClient, rpc } from "@/lib/supabase/admin";
import { authorizeAndExecuteDisbursement, reconcileDisbursement, retryFailedDisbursement } from "@/lib/services/disbursements";
import { runCollectionCycle } from "@/lib/services/collections";
import { expireCharges } from "@/lib/services/charges";
import { reconcilePendingDisbursements } from "@/lib/services/disbursements";
import { mockPix } from "@/lib/pix";
import { whatsappProvider } from "@/lib/messaging";
import { processPixWebhook } from "@/lib/services/webhook";
import { env } from "@/lib/env";
import { saveClient, type SaveClientInput } from "@/lib/services/clients";

export type ActionState = { error?: string; ok?: string } | undefined;

async function admin() { return assertRole(["admin"], { mfa: true }); }
function wrap<T extends unknown[]>(fn: (...a: T) => Promise<string>, paths: string[] = []) {
  return async (...a: T): Promise<ActionState> => {
    try { const ok = await fn(...a); paths.forEach((p) => revalidatePath(p)); return { ok }; } catch (e) { return { error: (e as Error).message }; }
  };
}

export const approveProposal = wrap(async (id: string, note: string) => { const s = await admin(); await rpc("wc_approve_proposal", { p_proposal_id: id, p_actor: s.userId, p_note: note || null }); return "Proposta aprovada; contrato criado aguardando desembolso."; }, ["/admin/propostas", "/admin/desembolsos"]);
export const declineProposal = wrap(async (id: string, note: string) => { const s = await admin(); await rpc("wc_decline_proposal", { p_proposal_id: id, p_actor: s.userId, p_note: note }); return "Proposta recusada."; }, ["/admin/propostas"]);

export const authorizeDisbursement = wrap(async (id: string) => {
  const s = await admin();
  const r = await authorizeAndExecuteDisbursement(id, s.userId);
  return r.status === "confirmed" ? "Pix enviado e confirmado. Contrato ativo e parcelas geradas." : r.status === "sent" ? "Pix enviado; aguardando confirmação do provedor." : r.status === "timeout" ? "Tempo limite no provedor. Nenhum reenvio será feito até a consulta de status." : `Falha: ${r.error}`;
}, ["/admin/desembolsos", "/admin"]);
export const consultDisbursement = wrap(async (id: string) => { await admin(); const r = await reconcileDisbursement(id); return `Status no provedor: ${r.status}`; }, ["/admin/desembolsos"]);
export const retryDisbursement = wrap(async (contractId: string) => { const s = await admin(); const r = await retryFailedDisbursement(contractId, s.userId); return `Nova tentativa: ${r.status}`; }, ["/admin/desembolsos"]);

export const caseAction = wrap(async (id: string, action: string, note?: string, target?: string) => {
  const s = await admin();
  await rpc("wc_case_action", { p_case_id: id, p_action: action, p_actor: s.userId, p_note: note ?? null, p_target: target ?? null });
  return "Caso atualizado.";
}, ["/admin/cobranca"]);
export const reviewClaim = wrap(async (id: string, confirmed: boolean, note?: string) => { const s = await admin(); await rpc("wc_review_claim", { p_claim_id: id, p_actor: s.userId, p_confirmed: confirmed, p_note: note ?? null }); return "Conferência registrada."; }, ["/admin/cobranca"]);
export const resolveReconciliation = wrap(async (id: string, action: string, note?: string) => { const s = await admin(); await rpc("wc_resolve_reconciliation", { p_item_id: id, p_action: action, p_actor: s.userId, p_note: note ?? null }); return "Item conciliado (auditado)."; }, ["/admin/conciliacao", "/admin"]);
export const linkPayment = wrap(async (id: string, installmentId: string, note?: string) => { const s = await admin(); await rpc("wc_link_payment", { p_item_id: id, p_installment_id: installmentId, p_actor: s.userId, p_note: note ?? null }); return "Pagamento vinculado e aplicado."; }, ["/admin/conciliacao"]);

export const runCollections = wrap(async () => { await admin(); const r = await runCollectionCycle(); return `Régua executada: ${JSON.stringify(r)}`; }, ["/admin/cobranca", "/dev/sandbox"]);
export const runReconcile = wrap(async () => { await admin(); const d = await reconcilePendingDisbursements(); const c = await expireCharges(); return `Conciliação: ${JSON.stringify({ d, c })}`; }, ["/admin/desembolsos", "/dev/sandbox"]);

export const saveSettings = wrap(async (key: string, value: Record<string, unknown>) => {
  const s = await admin();
  const db = adminClient();
  await db.rpc("wc_audit", { p_action: "settings.update", p_entity: "settings", p_entity_id: key, p_after: value }).then(() => {});
  const { error } = await db.from("settings").upsert({ key, value, updated_by: s.userId, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
  return "Configuração salva.";
}, ["/admin/configuracoes", "/admin/cartao"]);

export const setAgentActive = wrap(async (agentId: string, active: boolean) => { const s = await admin(); await rpc("wc_set_agent_active", { p_agent: agentId, p_active: active, p_actor: s.userId }); return active ? "Agente reativado." : "Agente desativado; acesso revogado e autoria preservada."; }, ["/admin/agentes"]);

export const createAgent = wrap(async (fullName: string, email: string, password: string, role: "agent" | "admin") => {
  const s = await admin();
  const db = adminClient();
  const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: fullName } });
  if (error || !data.user) throw new Error(error?.message ?? "erro ao criar usuário");
  const { error: pe } = await db.from("profiles").insert({ id: data.user.id, role, full_name: fullName, email, created_by: s.userId });
  if (pe) throw new Error(pe.message);
  return "Usuário criado.";
}, ["/admin/agentes"]);

// ---------- Simulador sandbox ----------
async function postWebhook(raw: string, signature: string) {
  const out = await processPixWebhook(raw, { "x-wc-signature": signature });
  return `HTTP ${out.status} · ${JSON.stringify(out.body)}`;
}
export const simPay = wrap(async (reference: string, amountCents?: number, receiver?: string) => { await admin(); if (!env.isSandbox) throw new Error("apenas sandbox"); const e = await mockPix().simulatePayment(reference, amountCents, { receiverAccount: receiver }); return postWebhook(e.raw, e.signature); }, ["/dev/sandbox", "/admin", "/admin/conciliacao"]);
export const simResend = wrap(async (eventRaw: string) => { await admin(); const e = mockPix().signEvent(JSON.parse(eventRaw)); return postWebhook(e.raw, e.signature); }, ["/dev/sandbox"]);
export const simExpire = wrap(async (reference: string) => { await admin(); const e = await mockPix().simulateExpire(reference); return postWebhook(e.raw, e.signature); }, ["/dev/sandbox"]);
export const simRefund = wrap(async (e2e: string, amountCents: number) => { await admin(); const e = await mockPix().simulateRefund(e2e, amountCents); return postWebhook(e.raw, e.signature); }, ["/dev/sandbox", "/admin/conciliacao"]);
export const simBadSignature = wrap(async (reference: string) => { await admin(); const e = mockPix().signEvent({ eventId: `evt_bad_${Date.now()}`, kind: "charge.paid", reference, amountCents: 1 }); return postWebhook(e.raw, "assinatura-invalida"); }, ["/dev/sandbox"]);
export const simPayoutWebhook = wrap(async (reference: string) => { await admin(); const e = await mockPix().simulatePayoutWebhook(reference); return postWebhook(e.raw, e.signature); }, ["/dev/sandbox", "/admin/desembolsos"]);

// ---------- Leads ----------
export const assignLead = wrap(async (leadId: string, agentId: string) => {
  const s = await admin();
  const r = await rpc<{ customer_id: string; reused?: boolean }>("wc_assign_lead", { p_lead: leadId, p_agent: agentId, p_actor: s.userId });
  const { inviteCustomer } = await import("@/lib/services/customers");
  const inv = await inviteCustomer(r.customer_id).catch(() => null);
  return r.reused ? "Cliente já existia; vinculado à carteira do agente." : inv ? `Cliente criado e convite ${inv.sms.ok ? "enviado por SMS" : "gerado (SMS falhou)"}.` : "Cliente criado na carteira do agente.";
}, ["/admin/leads"]);
export const discardLead = wrap(async (leadId: string, note: string) => { const s = await admin(); await rpc("wc_discard_lead", { p_lead: leadId, p_actor: s.userId, p_note: note }); return "Lead descartado."; }, ["/admin/leads"]);

export const toggleCardModality = wrap(async () => {
  await admin();
  const { data } = await adminClient().from("settings").select("value").eq("key", "card").maybeSingle();
  const card = (data?.value as { enabled?: boolean; integration_approved?: boolean; provider?: string | null }) ?? { enabled: false, integration_approved: false, provider: null };
  if (!card.enabled && !process.env.MP_ACCESS_TOKEN) throw new Error("configure MP_ACCESS_TOKEN (Mercado Pago) antes de ativar");
  const r = await saveSettings("card", { ...card, enabled: !card.enabled });
  if (r?.error) throw new Error(r.error);
  return card.enabled ? "Modalidade cartão desativada." : "Modalidade cartão ativada.";
}, ["/admin/cartao"]);

export const disburseCard = wrap(async (operationId: string) => {
  const s = await admin();
  const { disburseCardOperation } = await import("@/lib/services/card");
  const r = await disburseCardOperation(operationId, s.userId);
  return r.status === "confirmed" ? "Pix enviado e confirmado." : r.status === "sent" ? "Pix enviado; aguardando confirmação." : r.status === "already" ? "Já estava desembolsada." : r.status === "timeout" ? "Tempo limite; consulte antes de reenviar." : `Falha: ${r.error}`;
}, ["/admin/cartao"]);
export const syncCard = wrap(async (paymentId: string) => { await admin(); const { syncCardPayment } = await import("@/lib/services/card"); const r = await syncCardPayment(paymentId); return `Mercado Pago: ${JSON.stringify(r)}`; }, ["/admin/cartao"]);

// ---------- Baixa manual e WhatsApp ----------
export const manualSettle = wrap(async (installmentId: string, note: string) => {
  const s = await admin();
  const { adminClient } = await import("@/lib/supabase/admin");
  const { data: i } = await adminClient().from("installments").select("amount_cents, paid_cents").eq("id", installmentId).single();
  if (!i) throw new Error("parcela não encontrada");
  const remaining = Number(i.amount_cents) - Number(i.paid_cents);
  const r = await rpc<{ outcome: string }>("wc_manual_settle", { p_installment: installmentId, p_amount_cents: remaining, p_actor: s.userId, p_note: note || "baixa manual pelo admin" });
  return r.outcome === "already_paid" ? "Parcela já estava paga." : "Parcela baixada manualmente e registrada na auditoria.";
}, ["/admin/cobranca", "/admin"]);

/**
 * Baixa de uma parcela com valor e data escolhidos pelo admin.
 * Enquanto não há conciliação automática, é o caminho normal de entrada do
 * pagamento — não uma exceção. A data é a do extrato, que pode ser anterior a
 * hoje; o valor pode ser parcial e a parcela segue aberta pelo que falta.
 */
export const settleInstallment = wrap(async (installmentId: string, amountCents: number, paidAt: string, note: string) => {
  const s = await admin();
  if (!Number.isInteger(amountCents) || amountCents <= 0) throw new Error("Valor inválido.");
  const hoje = new Date().toISOString().slice(0, 10);
  if (paidAt > hoje) throw new Error("A data do pagamento não pode estar no futuro.");
  const r = await rpc<{ outcome: string; remaining_cents?: number }>("wc_manual_settle", {
    p_installment: installmentId,
    p_amount_cents: amountCents,
    p_actor: s.userId,
    p_note: note?.trim() || "baixa manual pelo admin",
    p_paid_at: `${paidAt}T12:00:00-03:00`,
  });
  if (r.outcome === "already_paid") return "Esta parcela já estava paga.";
  const falta = Number(r.remaining_cents ?? 0);
  return falta > 0
    ? `Baixa registrada. Faltam ${(falta / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} nesta parcela.`
    : "Parcela quitada e registrada na auditoria.";
}, ["/admin", "/admin/cobranca", "/admin/relatorio"]);

/** Os dois planos de amortização, para a tela da baixa mostrar lado a lado. */
export async function previewExcedenteAction(installmentId: string, excedenteCents: number) {
  await admin();
  const { previewExcedente } = await import("@/lib/services/amortization");
  return previewExcedente(installmentId, excedenteCents);
}

/**
 * Pagamento maior que a parcela: quita a parcela e o que sobra abate o
 * principal, com as parcelas futuras refeitas no modo escolhido pelo admin.
 * Os dois passos são registrados em separado — um pagamento da parcela e um de
 * amortização —, porque no extrato eles são coisas diferentes.
 */
export const settleWithExcess = wrap(async (
  installmentId: string, totalCents: number, mode: "encurtar" | "reduzir", paidAt: string, note: string,
) => {
  const s = await admin();
  const { adminClient } = await import("@/lib/supabase/admin");
  const { aplicarAmortizacao } = await import("@/lib/services/amortization");
  const hoje = new Date().toISOString().slice(0, 10);
  if (paidAt > hoje) throw new Error("A data do pagamento não pode estar no futuro.");

  const { data: i } = await adminClient().from("installments")
    .select("amount_cents, paid_cents").eq("id", installmentId).maybeSingle();
  if (!i) throw new Error("Parcela não encontrada.");
  const falta = Number(i.amount_cents) - Number(i.paid_cents);
  if (totalCents <= falta) throw new Error("Use a baixa simples: o valor não passa do que falta na parcela.");

  const excedente = totalCents - falta;
  await rpc("wc_manual_settle", {
    p_installment: installmentId, p_amount_cents: falta, p_actor: s.userId,
    p_note: note?.trim() || "baixa manual pelo admin", p_paid_at: `${paidAt}T12:00:00-03:00`,
  });
  const r = await aplicarAmortizacao(installmentId, excedente, mode, paidAt, note, s.userId);

  const brl = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  return r.parcelas_novas === 0
    ? `Parcela quitada e ${brl(excedente)} amortizados. Contrato liquidado.`
    : `Parcela quitada e ${brl(excedente)} abatidos do principal. Saldo agora ${brl(Number(r.saldo_cents))}, em ${r.parcelas_novas} parcelas.`;
}, ["/admin", "/admin/cobranca", "/admin/relatorio"]);

// ---------- Ajuste de condições na proposta ----------
/** Simulação da nova condição, para a tela mostrar antes de gravar. */
export async function previewRepriceAction(principalCents: number, monthlyRate: string, termMonths: number) {
  await admin();
  const { buildSchedule } = await import("@/lib/finance/price");
  try {
    return { snapshot: buildSchedule({ principalCents, monthlyRate, termMonths }) };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/**
 * Ajusta taxa e prazo durante a análise e manda a proposta de volta ao cliente.
 * Mudou a condição, cai o aceite anterior: ele concordou com outro contrato.
 */
export const repriceProposal = wrap(async (
  proposalId: string, monthlyRate: string, termMonths: number, note: string, avisar: boolean,
) => {
  const s = await admin();
  const { adminClient } = await import("@/lib/supabase/admin");
  const { buildSchedule } = await import("@/lib/finance/price");
  const db = adminClient();

  const { data: p } = await db.from("proposals")
    .select("principal_cents, customer_id, schedule_snapshot, status").eq("id", proposalId).maybeSingle();
  if (!p) throw new Error("Proposta não encontrada.");

  const rate = Number(monthlyRate);
  if (!Number.isFinite(rate) || rate < 0 || rate > 1) throw new Error("Taxa fora do intervalo (0 a 100% ao mês).");
  if (!Number.isInteger(termMonths) || termMonths < 1) throw new Error("Prazo inválido.");

  const antigo = p.schedule_snapshot as { product?: unknown };
  const snapshot = {
    ...buildSchedule({ principalCents: p.principal_cents, monthlyRate, termMonths }),
    product: antigo?.product ?? null,
  };

  const r = await rpc<{ aceite_invalidado: boolean }>("wc_reprice_proposal", {
    p_proposal: proposalId, p_monthly_rate: rate, p_term_months: termMonths,
    p_snapshot: snapshot, p_actor: s.userId, p_note: note || null,
  });

  let aviso = "";
  if (avisar) {
    try {
      const { createPortalLink } = await import("@/lib/services/links");
      const { notifyCustomer } = await import("@/lib/services/notify");
      const { data: c } = await db.from("customers").select("phone").eq("id", p.customer_id).single();
      const { url } = await createPortalLink(p.customer_id, null, 72);
      const sms = await notifyCustomer(c?.phone ?? "", `Sua proposta da WorldCred foi atualizada. Confira e aceite: ${url}`);
      aviso = sms.ok ? " Cliente avisado." : ` Aviso ao cliente falhou (${sms.error}).`;
    } catch (e) {
      aviso = ` Não foi possível avisar o cliente (${(e as Error).message}).`;
    }
  }

  return r.aceite_invalidado
    ? `Condição atualizada. O aceite anterior foi invalidado: o cliente precisa aceitar de novo.${aviso}`
    : `Condição atualizada e proposta reenviada.${aviso}`;
}, ["/admin/propostas", "/admin"]);

// ---------- Cobrança com valor combinado ----------
/** Emite o QR da parcela no valor combinado, com o destino do excedente junto. */
export async function createChargeAction(
  installmentId: string, amountCents: number, excessMode: "encurtar" | "reduzir" | null,
) {
  const s = await admin();
  try {
    const { getOrCreateCharge } = await import("@/lib/services/charges");
    const charge = await getOrCreateCharge(installmentId, s.userId, {
      amountCents, excessMode: excessMode ?? undefined,
    });
    return { charge };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Manda a cobrança vigente para o cliente no WhatsApp, com QR e copia e cola. */
export const sendChargeAction = wrap(async (installmentId: string) => {
  await admin();
  const { buildInstallmentMessage, getWhatsAppSettings } = await import("@/lib/services/messages");
  const { whatsappProvider } = await import("@/lib/messaging");
  const { adminClient } = await import("@/lib/supabase/admin");

  const { data: i } = await adminClient().from("installments")
    .select("contracts(customers(phone))").eq("id", installmentId).maybeSingle();
  const fone = (i?.contracts as unknown as { customers: { phone: string | null } } | null)?.customers?.phone;
  if (!fone) throw new Error("Cliente sem telefone cadastrado.");

  const wa = await getWhatsAppSettings();
  const built = await buildInstallmentMessage(installmentId, "D0", { withQr: wa.send_qr_image });
  if ("skip" in built) throw new Error(`Não dá para enviar: ${built.skip}`);

  const p = whatsappProvider();
  const r = built.imageBase64
    ? await p.sendImage(fone, built.imageBase64, built.text)
    : await p.sendText(fone, built.text);
  if (!r.ok) throw new Error(`Envio falhou: ${r.error}`);
  if (wa.send_copy_paste && built.copyPaste) await p.sendText(fone, built.copyPaste).catch(() => {});
  return p.name === "mock"
    ? "Enviado pelo provedor simulado — nada saiu de verdade. Configure o WhatsApp para valer."
    : "Cobrança enviada no WhatsApp.";
}, ["/admin"]);

export const sendWhatsAppTest = wrap(async (phone: string) => {
  await admin();
  const p = whatsappProvider();
  const r = await p.sendText(phone, "WorldCred: teste de conexão do WhatsApp. Se você recebeu esta mensagem, a régua de cobrança está pronta para enviar o QR do Pix.");
  if (!r.ok) throw new Error(r.error ?? "falha no envio");
  return `Mensagem enviada por ${p.name}${r.providerMessageId ? ` (id ${r.providerMessageId})` : ""}.`;
}, ["/dev/whatsapp"]);

export async function refreshWhatsAppPairing(): Promise<{ error?: string; qr?: string; code?: string; state?: string }> {
  try {
    await admin();
    const p = whatsappProvider();
    if (!p.pairingQr) return { state: "Este provedor não usa pareamento por QR." };
    const r = await p.pairingQr();
    return { qr: r.qrBase64, code: r.pairingCode, state: r.state };
  } catch (e) { return { error: (e as Error).message }; }
}

// ---------- Cadastro de clientes ----------
export const saveClientAction = wrap(async (input: SaveClientInput) => {
  const s = await admin();
  const id = await saveClient(input, s.userId);
  revalidatePath(`/admin/clientes/${id}`);
  return input.id ? "Cadastro atualizado." : "Cliente cadastrado.";
}, ["/admin/clientes", "/admin"]);
