# Anonimus.space

Chat aleatório anônimo. HTML, CSS e JavaScript puros, sem build, no GitHub Pages; Firebase no plano grátis.

## Interface
- Toda página ou tela nova usa a skill **ui-ux-pro-max**. Se ela não estiver instalada, baixe o pacote npm `uipro-cli` fora do repositório (`npm pack`) e use só o buscador `assets/scripts/search.py`.
- Siga o sistema que já existe em `base.css`: rosa é "você", azul é "a outra pessoa", fonte Plus Jakarta Sans, ícones Lucide em `icones.svg`. Temas claro e escuro.

## Regras do banco
- Mudou `database.rules.json`? O dono do projeto precisa publicar no console do Firebase antes do merge.
- O chat mostra o uid ao parceiro: nada público pode ligar um uid a um @.
