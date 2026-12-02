// Função da Vercel: recebe o pedido do app e consulta o Gemini.
// Se um modelo estiver sobrecarregado (503) ou sem cota (429), tenta o próximo.
module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ erro: "Método não permitido." });

  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(500).json({ erro: "A chave GEMINI_API_KEY não foi configurada na Vercel." });

  let body = req.body || {};
  if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }

  const tipo = body.tipo === "s" ? "séries" : "filmes";
  const descricao = String(body.descricao || "").slice(0, 500).trim() || "me surpreenda";
  const historico = Array.isArray(body.historico) ? body.historico.slice(-80) : [];
  const lista = historico
    .map(h => `${String(h.titulo).slice(0, 80)} (nota ${Number(h.nota) || 0})`)
    .join("; ") || "nenhum";

  const prompt =
    `Você indica ${tipo} em português do Brasil. Pedido da pessoa: "${descricao}". ` +
    `Já assistidos, com nota de 1 a 5: ${lista}. ` +
    `Indique 5 títulos que existem de verdade e que NÃO estejam na lista de já assistidos. ` +
    `Use as notas para entender o gosto: notas 4 e 5 indicam que gostou, notas 1 e 2 que não gostou. ` +
    `Responda somente com JSON neste formato: {"itens":[{"titulo":"","ano":0,"motivo":""}]}. ` +
    `O motivo é uma frase curta explicando por que combina com a pessoa.`;

  const modelos = [process.env.GEMINI_MODEL, "gemini-3.5-flash-lite", "gemini-3.5-flash", "gemini-3.8-flash"].filter(Boolean);
  const inicio = Date.now();
  let ultimo = 0;

  for (const model of modelos) {
    if (Date.now() - inicio > 8000) break;
    let r;
    try {
      r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        signal: AbortSignal.timeout(6000),
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json", temperature: 0.9 }
        })
      });
    } catch {
      ultimo = 504;
      continue;
    }

    if (!r.ok) {
      ultimo = r.status;
      if ([429, 503, 504, 404].includes(r.status)) continue;
      return res.status(502).json({ erro: `O Gemini devolveu o erro ${r.status}.` });
    }

    try {
      const data = await r.json();
      const texto = data.candidates[0].content.parts.map(p => p.text || "").join("");
      const itens = JSON.parse(texto.replace(/```json|```/g, "").trim()).itens;
      return res.status(200).json({ itens: itens.slice(0, 5) });
    } catch {
      ultimo = 502;
      continue;
    }
  }

  const msg = ultimo === 429
    ? "O limite gratuito do Gemini acabou por agora. Tente mais tarde."
    : "O Gemini está sobrecarregado agora. Espere um minuto e toque em Indicar de novo.";
  return res.status(502).json({ erro: msg });
};
