# Cobogó

Jogo de pedras para 2 a 4 pessoas, direto no navegador: junte sequências e trincas, remonte a mesa e fique sem pedras antes dos outros. Dá para jogar com amigos por um link ou treinar contra o computador.

Não há servidor de jogo. A página é estática, os jogadores se ligam uns aos outros por WebRTC ([PeerJS](https://peerjs.com)) e as regras rodam em WebAssembly, escritas em Rust.

## Rodar

```sh
npm install
npm run dev      # desenvolvimento
npm run build    # gera a página em dist/
```

O motor compilado (`src/engine.wasm`) vai no repositório, então Rust só é preciso para mudar as regras:

```sh
npm run engine   # recompila o motor (alvo wasm32-unknown-unknown)
npm test         # testes do motor, das fileiras da mesa e das prateleiras da mão
npm run e2e      # duas pessoas jogando uma rodada inteira, em navegadores separados
npm run e2e:movimentos   # arrastar, encaixar, dividir e arrumar a mão, em três tamanhos de tela
npm run e2e:acaso        # arrasta ao acaso e confere que nenhuma pedra some
npm run e2e:telas        # partidas contra o computador em cinco tamanhos de tela; SHOTS=pasta guarda fotos
```

No `e2e`, `CHROME=caminho` escolhe o navegador, `REAL=1` usa o serviço público do PeerJS e `SITE=endereço` testa uma página publicada.

`npm run publicar` gera a página e envia `main` e `gh-pages`, para o GitHub Pages.

## Como funciona

| Parte | Onde |
| --- | --- |
| Conjuntos, pontos, encaixe e divisão das pedras | `engine/src/tiles.rs` |
| Solucionador: a melhor mesa possível com as pedras dadas | `engine/src/solver.rs` |
| Partida, computador e o que cada um pode ver | `engine/src/game.rs` |
| Sala: lugares, relógio, quem caiu | `src/room.ts` |
| Ligação entre os navegadores | `src/net.ts` |
| Mão em até três prateleiras | `src/rack.ts` |
| Fileiras da mesa, na tela de cada um | `src/lines.ts` |
| Mesa: arrastar, tocar, animar | `src/board.ts` |
| Bichos dos jogadores: desenho e humor | `src/faces.ts` |
| Fichas, relógio, falas, faixa e folhas da vitória | `src/players.ts` |

O navegador de quem cria a sala é o árbitro: guarda a partida, confere cada jogada e manda a cada pessoa só as pedras dela.

## Limites conhecidos

- Se quem criou a sala fechar a página, a partida para. Recarregar a mesma aba retoma de onde estava.
- Quem criou a sala consegue ver as mãos de todos, se abrir as ferramentas do navegador.
- Não há servidor de repasse (TURN): em algumas redes, como as de certas empresas e operadoras, a ligação direta não se forma.
