# Planner — Liquid Glass

Planner pessoal em PWA (visual "vidro líquido" do iOS 26). Roda no **iPhone/iPad** (instalado pelo Safari) e no **Windows** (instalado pelo Edge/Chrome, ótimo para a terceira tela touch).

**Telas:** Hoje · Semana (arrastar/redimensionar eventos) · Tarefas · Hábitos · Notas e Diário · Foco (Pomodoro) · Metas · Revisão semanal · Música · Seu PC · Painel (cockpit) · Ajustes.

**Temas:** Automático (segue o sistema), Oceano, Nuvem, Aurora, Pôr do sol, Neon, Grafite, OLED preto, Sakura e Areia, com cor de destaque livre (Ajustes). No Painel, o botão de engrenagem troca de tema na hora.

**Telas grandes:** a interface é toda em unidades relativas e escala sozinha (Ajustes → Tamanho da interface: Auto, 100% a 250%). Em 4K sem escalonamento do Windows ela chega a 200% e continua nítida.

Os dados ficam salvos no próprio aparelho (offline). Há backup em JSON nos Ajustes. A sincronização em nuvem foi deixada para depois: `hooks.afterSave` em `js/core.js` é o ponto onde ela se encaixa.

## Windows (terceira tela)

1. Instale o [Node.js](https://nodejs.org) (versão 18 ou mais nova).
2. Dê dois cliques em **iniciar-agente.bat**. Ele abre `http://localhost:7799`.
3. No Edge/Chrome: menu → **Instalar Planner**. Abra o app instalado, arraste a janela para a terceira tela e entre em **Painel** (botão de tela cheia no topo).
4. Para o agente subir junto com o Windows: `Win + R` → `shell:startup` → coloque ali um atalho para `iniciar-agente.bat`.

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
js/focus.js            timer Pomodoro
agent/agent.js         agente do Windows
```
