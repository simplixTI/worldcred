import { describe, expect, it } from "vitest";
import { gradeLead, qualidadeDaRenda } from "@/lib/services/lead-grade";

const AG = "11111111-1111-4111-8111-111111111111";

describe("faixa do lead", () => {
  it("verde: CLT com 2 anos ou mais e agente apontado", () => {
    expect(gradeLead({ income_source: "clt", employment_months: 24, agent_id: AG }).grade).toBe("verde");
    expect(gradeLead({ income_source: "clt", employment_months: 120, agent_id: AG }).grade).toBe("verde");
  });

  it("azul: CLT entre 1 e 2 anos com agente", () => {
    expect(gradeLead({ income_source: "clt", employment_months: 12, agent_id: AG }).grade).toBe("azul");
    expect(gradeLead({ income_source: "clt", employment_months: 23, agent_id: AG }).grade).toBe("azul");
  });

  it("amarelo: fora de CLT com agente", () => {
    for (const fonte of ["pj", "empresario", "autonomo", "aposentado", "outro"]) {
      expect(gradeLead({ income_source: fonte, employment_months: 240, agent_id: AG }).grade).toBe("amarelo");
    }
  });

  it("amarelo também para CLT recém-admitido, que as quatro regras não cobriam", () => {
    const r = gradeLead({ income_source: "clt", employment_months: 6, agent_id: AG });
    expect(r.grade).toBe("amarelo");
    expect(r.motivo).toMatch(/menos de 1 ano/);
  });

  it("amarelo quando a renda nem foi informada", () => {
    const r = gradeLead({ income_source: null, employment_months: null, agent_id: AG });
    expect(r.grade).toBe("amarelo");
    expect(r.motivo).toBe("renda não informada");
  });

  it("vermelho sempre que falta agente, qualquer que seja a renda", () => {
    expect(gradeLead({ income_source: "clt", employment_months: 240, agent_id: null }).grade).toBe("vermelho");
    expect(gradeLead({ income_source: null, employment_months: null, agent_id: null }).grade).toBe("vermelho");
  });

  it("o vermelho carrega a faixa que o lead terá depois de atribuído", () => {
    // é o que evita confundir "lead sem dono" com "lead ruim"
    const bom = gradeLead({ income_source: "clt", employment_months: 36, agent_id: null });
    expect(bom.grade).toBe("vermelho");
    expect(bom.qualidade).toBe("verde");

    const medio = gradeLead({ income_source: "pj", employment_months: 36, agent_id: null });
    expect(medio.qualidade).toBe("amarelo");
  });

  it("o motivo diz em anos quando passa de doze meses", () => {
    expect(qualidadeDaRenda({ income_source: "clt", employment_months: 36 }).motivo).toBe("CLT há 3 anos");
    expect(qualidadeDaRenda({ income_source: "clt", employment_months: 12 }).motivo).toBe("CLT há 1 ano");
    expect(qualidadeDaRenda({ income_source: "clt", employment_months: 5 }).motivo).toMatch(/5 meses/);
  });
});
