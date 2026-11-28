// Script de backup automático do Almoxarifado Guandu.
// Roda dentro do GitHub Actions (não no seu computador, não no navegador).
// Usa a service_role key (guardada como Secret do GitHub, nunca aparece no código)
// para ler todas as tabelas do Supabase e salvar um arquivo .json com data.

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error("Faltam as variáveis SUPABASE_URL / SUPABASE_SERVICE_KEY (secrets do GitHub).");
  process.exit(1);
}

const TABELAS = [
  "obras", "fornecedores", "materiais", "estoque", "lotes", "locais",
  "requisicoes", "pedidos", "movimentacoes", "programacao", "agendamentos",
  "profiles",
];

const PK_POR_TABELA = {
  obras: "codigo", fornecedores: "codigo", materiais: "codigo", estoque: "id", lotes: "id",
  requisicoes: "numero", pedidos: "numero", movimentacoes: "id", agendamentos: "id",
  programacao: "id", locais: "id", profiles: "id",
};

const TAMANHO_PAGINA = 1000; // o PostgREST do Supabase limita cada resposta por padrão; paginamos com o header Range pra não perder linhas.

// Pasta onde o arquivo de backup é salvo. O workflow aponta isso para dentro do
// repositório PRIVADO de backup (clonado à parte), nunca para o repositório do site.
const PASTA_DESTINO = process.env.PASTA_DESTINO || "backups";

async function buscarTabela(nome) {
  const pk = PK_POR_TABELA[nome] || "id";
  const linhas = [];
  let inicio = 0;
  for (;;) {
    const fim = inicio + TAMANHO_PAGINA - 1;
    // Ordena pela chave primária pra paginação ficar estável entre uma página e outra.
    const resp = await fetch(`${SUPABASE_URL}/rest/v1/${nome}?select=*&order=${pk}.asc`, {
      headers: {
        apikey: SERVICE_KEY,
        Authorization: `Bearer ${SERVICE_KEY}`,
        Range: `${inicio}-${fim}`,
        Prefer: "count=exact",
      },
    });
    if (!resp.ok && resp.status !== 206) {
      const texto = await resp.text();
      throw new Error(`Falha ao ler "${nome}" (range ${inicio}-${fim}): ${resp.status} ${texto}`);
    }
    const pagina = await resp.json();
    linhas.push(...pagina);
    if (pagina.length < TAMANHO_PAGINA) break; // última página
    inicio += TAMANHO_PAGINA;
  }
  return linhas;
}

async function main() {
  const backup = { geradoEm: new Date().toISOString() };
  let totalLinhas = 0;

  for (const tabela of TABELAS) {
    console.log(`Lendo tabela: ${tabela}...`);
    const linhas = await buscarTabela(tabela);
    backup[tabela] = linhas;
    totalLinhas += linhas.length;
    console.log(`  -> ${linhas.length} linha(s)`);
  }

  if (totalLinhas === 0) {
    console.error("Nenhuma linha encontrada em nenhuma tabela — abortando para não sobrescrever backups bons com um arquivo vazio.");
    process.exit(1);
  }

  const fs = await import("node:fs");
  const hoje = new Date().toISOString().slice(0, 10);
  const nomeArquivo = `${PASTA_DESTINO}/backup_${hoje}.json`;
  fs.mkdirSync(PASTA_DESTINO, { recursive: true });
  fs.writeFileSync(nomeArquivo, JSON.stringify(backup, null, 2));
  console.log(`Backup salvo em ${nomeArquivo} (${totalLinhas} linhas no total).`);
}

main().catch((e) => {
  console.error("Backup falhou:", e);
  process.exit(1);
});
