"use client";
import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { CopyButton } from "@/components/motion";
import { Share2, QrCode, MessageCircle } from "lucide-react";

/**
 * O link do agente, pronto para sair daqui direto para o WhatsApp do cliente.
 *
 * O QR é desenhado no navegador a partir da mesma URL: é para mostrar na tela
 * do celular numa conversa presencial, sem depender de serviço de terceiro
 * para gerar imagem de um dado que já está aqui.
 */
export function LinkPanel({ url, codigo, nome }: { url: string; codigo: string; nome: string }) {
  const primeiro = nome.split(" ")[0] || "seu consultor";
  const texto = `Oi! Sou ${primeiro}, da WorldCred. Simule seu crédito por aqui que eu acompanho seu pedido: ${url}`;
  const zap = `https://wa.me/?text=${encodeURIComponent(texto)}`;

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
      className="card overflow-hidden"
    >
      <div className="grid gap-6 p-6 md:grid-cols-[1fr_auto] md:p-8">
        <div className="min-w-0">
          <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">Seu link</span>
          <p className="mt-1 break-all text-lg font-bold text-navy">{url}</p>

          <div className="mt-4 flex flex-wrap gap-2">
            <CopyButton text={url} label="Copiar link" done="Link copiado!" />
            <a href={zap} target="_blank" rel="noreferrer" className="btn-green">
              <MessageCircle size={15} /> Enviar no WhatsApp
            </a>
            <CopyButton text={texto} label="Copiar mensagem pronta" done="Mensagem copiada!" />
          </div>

          <div className="mt-5 rounded-xl bg-bg p-3 text-sm">
            <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              Se preferir ditar o código
            </span>
            <p className="mt-1">
              O cliente pode se cadastrar sozinho e digitar{" "}
              <b className="font-mono text-navy">{codigo}</b> no campo de indicação.
              Dá na mesma: o pedido cai no seu nome.
            </p>
          </div>

          <p className="mt-4 flex items-start gap-1.5 text-xs text-muted">
            <Share2 size={13} className="mt-0.5 shrink-0" />
            Quem entra por este link aparece em “Pedidos recentes” aqui embaixo assim que termina
            a simulação, mesmo antes de criar a conta.
          </p>
        </div>

        <div className="flex flex-col items-center gap-2 md:border-l md:border-line md:pl-6">
          <QrCanvas text={url} />
          <span className="flex items-center gap-1 text-[11px] text-muted">
            <QrCode size={12} /> aponte a câmera
          </span>
        </div>
      </div>
    </motion.div>
  );
}

/**
 * QR Code desenhado no canvas. Implementação própria e pequena: a alternativa
 * era mandar a URL do agente para um gerador de terceiro só para virar imagem.
 */
function QrCanvas({ text, size = 168 }: { text: string; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [pronto, setPronto] = useState(false);

  useEffect(() => {
    let vivo = true;
    (async () => {
      const { default: QRCode } = await import("qrcode");
      if (!vivo || !ref.current) return;
      await QRCode.toCanvas(ref.current, text, {
        width: size,
        margin: 1,
        color: { dark: "#101e5a", light: "#ffffff" },
        errorCorrectionLevel: "M",
      });
      if (vivo) setPronto(true);
    })().catch(() => {});
    return () => { vivo = false; };
  }, [text, size]);

  return (
    <div
      className="grid place-items-center rounded-2xl bg-white p-2 ring-1 ring-line"
      style={{ width: size + 16, height: size + 16 }}
    >
      <canvas ref={ref} width={size} height={size} className={pronto ? "" : "opacity-0"} aria-label="QR Code do link de indicação" />
    </div>
  );
}
