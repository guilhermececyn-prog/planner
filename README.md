# Planner — Liquid Glass

Planner pessoal em PWA (visual "vidro líquido" do iOS 26). Roda no **iPhone/iPad** (instalado pelo Safari) e no **Windows** (instalado pelo Edge/Chrome, ótimo para a terceira tela touch).

**Telas:** Hoje · Semana (arrastar/redimensionar eventos) · Tarefas · Hábitos · Notas e Diário · Foco (Pomodoro) · Metas · Revisão semanal · Música · Seu PC · Painel (cockpit) · Ajustes.

**Temas:** Automático (segue o sistema), Oceano, Nuvem, Aurora, Pôr do sol, Neon, Grafite, OLED preto, Sakura e Areia, com cor de destaque livre (Ajustes). No Painel, o botão de engrenagem troca de tema na hora.

**Telas grandes:** a interface é toda em unidades relativas e escala sozinha (Ajustes → Tamanho da interface: Auto, 100% a 250%). Em 4K sem escalonamento do Windows ela chega a 200% e continua nítida.

Os dados ficam salvos no próprio aparelho (offline) e podem ser sincronizados entre aparelhos pelo Supabase (veja abaixo). Há também backup em JSON nos Ajustes.

## Windows (terceira tela)

1. Instale o [Node.js](https://nodejs.org) (versão 18 ou mais nova).
2. Dê dois cliques em **iniciar-agente.bat**. Ele abre `http://localhost:7799`.
3. No Edge/Chrome: menu → **Instalar Planner**. Abra o app instalado, arraste a janela para a terceira tela e entre em **Painel** (botão de tela cheia no topo).
4. **Botão para ligar o agente pelo app** (em vez de iniciar com o Windows): dê dois cliques em `instalar-botao-agente.bat` (uma vez). Ele registra o endereço `planner-agente://` e remove o início automático antigo, se existir. Depois, o botão **Iniciar agente** (Hoje, Seu PC, Painel e Ajustes, só no Windows) liga o agente sem janela. Na primeira vez o navegador pergunta se pode abrir o Planner Agente: marque para sempre permitir. Para desfazer, use `remover-botao-agente.bat`. Se mover a pasta, rode o instalador de novo. Erros ficam em `agent/agent.log`.

O agente (`agent/agent.js`, sem dependências) envia CPU por thread, RAM, discos e GPU NVIDIA (via `nvidia-smi`) a cada segundo. Ele escuta só em `127.0.0.1`. Para liberar na rede local use `set HOST=0.0.0.0` antes de rodar.

### Música (pastas do PC)
Em **Música → Adicionar pasta**, escolha suas pastas. Elas ficam guardadas no navegador (Edge/Chrome); se o navegador pedir, toque no cadeado da pasta para reautorizar. Dá para navegar pelas subpastas, tocar a pasta toda (com ou sem aleatório) e **Indexar** a biblioteca para buscar por nome. Capa, título e artista vêm das tags ID3 (MP3) e FLAC. O visualizador tem 3 estilos (toque nele para trocar).

## iPhone / iPad

O iOS exige **HTTPS** para instalar como app. Publique esta pasta em qualquer hospedagem estática (GitHub Pages, Cloudflare Pages, Netlify — todas têm plano grátis), abra o link no **Safari** → Compartilhar → **Adicionar à Tela de Início**.

No iOS o Safari não deixa guardar pastas: em Música use "Escolher músicas" ou "Escolher pasta" a cada sessão. O painel do PC só aparece no iPhone se o agente estiver acessível (veja `HOST` acima e o campo "URL do agente" em Ajustes), e nesse caso o app precisa ser aberto por `http`, não por HTTPS.

## Arquivos

```
index.html · manifest.webmanifest · sw.js
css/style.css          visual (vidro líquido, claro/escuro)
js/core.js             estado local, sheets, ícones
js/views.js            todas as telas
js/music.js            player, pastas, tags, visualizador
js/monitor.js          cliente do agente (CPU/RAM/GPU)
js/sync.js             sincronização com o Supabase
js/themes.js           temas e escala da interface
supabase/schema.sql    tabela + regras de acesso (RLS)
js/focus.js            timer Pomodoro
agent/agent.js         agente do Windows
```

## Sincronização entre PC e iPhone (Supabase, grátis)

O app funciona sem nuvem. Para sincronizar, crie um projeto gratuito e ligue-o em Ajustes → Sincronização.

1. Em [supabase.com](https://supabase.com), crie uma conta e um **New project** (região South America / São Paulo, se houver; guarde a senha do banco).
2. No projeto: **SQL Editor** → cole o conteúdo de `supabase/schema.sql` → **Run**.
3. **Authentication → Sign In / Providers → Email**: desligue **Confirm email** (assim você entra logo após criar a conta).
4. **Project Settings → API**: copie o **Project URL** e a chave **anon public**. Elas são públicas por desenho; quem protege os dados é a RLS do `schema.sql` e o seu login.
5. No app (Ajustes → Sincronização): cole URL e chave → **Salvar projeto** → e-mail e senha → **Criar conta**.
6. Depois de criar a sua conta, volte em **Authentication → Sign In / Providers** e desligue **Allow new users to sign up**, para ninguém mais criar contas no seu projeto.
7. No iPhone: instale o app pela Tela de Início, abra-o, vá em Ajustes → Sincronização e cole o **link de configuração** (gerado no PC em "Link para outro aparelho") em "Usar link"; depois entre com o mesmo e-mail e senha. No iOS o app instalado tem armazenamento separado do Safari, por isso a configuração é feita dentro do app instalado.

Como funciona: cada item (tarefa, evento, hábito, nota, meta, dia do diário, revisão, sessão de foco) é mesclado individualmente, e vence quem editou por último; exclusões também sincronizam. A sincronização roda ao editar, ao voltar para o app, ao ficar online e a cada minuto. Tema, escala, música e timer ficam por aparelho.
