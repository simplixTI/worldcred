"use client";
import { createContext, useContext, useState } from "react";
import type { PickerLimits } from "@/components/loan-picker";

/**
 * Valor e prazo escolhidos no simulador do topo, compartilhados com o resto da
 * página. Sem isto o formulário de contato lá embaixo chegaria sem saber quanto
 * a pessoa pediu, e o lead nasceria sem a informação mais útil da triagem.
 *
 * O provedor é um Client Component que envolve seções do servidor: quem consome
 * é cliente, o resto da página continua renderizando no servidor.
 */
interface Credito {
  principal: number;
  term: number;
  setPrincipal: (v: number) => void;
  setTerm: (v: number) => void;
}

const Ctx = createContext<Credito | null>(null);

export function CreditoProvider({ limits, initialPrincipal, initialTerm, children }: {
  limits: PickerLimits;
  initialPrincipal: number;
  initialTerm: number;
  children: React.ReactNode;
}) {
  const clampP = (v: number) =>
    Math.min(Math.max(Math.round(v / limits.step_cents) * limits.step_cents, limits.min_cents), limits.max_cents);
  const clampT = (v: number) => Math.min(Math.max(v, limits.min_term), limits.max_term);
  const [principal, setP] = useState(clampP(initialPrincipal || 200000));
  const [term, setT] = useState(clampT(initialTerm || 10));
  return (
    <Ctx.Provider value={{ principal, term, setPrincipal: (v) => setP(clampP(v)), setTerm: (v) => setT(clampT(v)) }}>
      {children}
    </Ctx.Provider>
  );
}

export function useCredito() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useCredito precisa estar dentro de CreditoProvider");
  return c;
}
