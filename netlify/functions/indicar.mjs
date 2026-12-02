// Função do Netlify: recebe o pedido do app e consulta o Gemini.
// A chave fica guardada no Netlify (variável GEMINI_API_KEY), nunca na página.
const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json" } });

export default async (req) => {
  if (req.method !== "POST") return json({ erro: "Método não permitido." }, 405);

  const key = Netlify.env.get("GEMINI_API_KEY");
  if (!key) return json({ erro: "A chave GEMINI_API_KEY não foi configurada no Netlify." }, 500);
  const model = Netlify.env.get("GEMINI_MODEL") || "gemini-3.8-flash";

  let body;
  try { body = await req.json(); } catch { return json({ erro: "Pedido inválido." }, 400); }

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

  let r;
  try {
    r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json", temperature: 0.9 }
      })
    });
  } catch {
    return json({ erro: "Não consegui falar com o Gemini. Tente de novo." }, 502);
  }

  if (!r.ok) {
    if (r.status === 429) return json({ erro: "O limite gratuito do Gemini acabou por agora. Tente mais tarde." }, 429);
    if (r.status === 404) return json({ erro: `O modelo "${model}" não foi encontrado. Troque o nome na variável GEMINI_MODEL.` }, 502);
    return json({ erro: `O Gemini devolveu o erro ${r.status}.` }, 502);
  }

  try {
    const data = await r.json();
    const texto = data.candidates[0].content.parts.map(p => p.text || "").join("");
    const itens = JSON.parse(texto.replace(/```json|```/g, "").trim()).itens;
    return json({ itens: itens.slice(0, 5) });
  } catch {
    return json({ erro: "A resposta veio num formato inesperado. Tente de novo." }, 502);
  }
};
