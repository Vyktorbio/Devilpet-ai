# Arena: a mosca com vontades próprias

`arena/` é uma página independente em que a Diabinha vive sozinha numa arena circular. Ela se move por conta própria e escolhe o que fazer de acordo com o que sente e com o que quer naquele momento. A Virtual Fly (`index.html`, conectoma MaleCNS e física MuJoCo) continua igual e separada.

Abra `arena/index.html` por um servidor local, por exemplo `python3 -m http.server` na raiz do repositório, ou na versão publicada no GitHub Pages, em `/arena/`.

## Arquivos

| Arquivo | Função |
|---|---|
| `arena/world.js` | Mundo (comida, água, sombra, dia e noite, ameaças), órgãos dos sentidos e corpo. Não usa DOM nem Three.js. |
| `arena/mind.js` | Mente: vontades, escolha do comportamento, aprendizado de cheiros e memória salva. Não usa DOM nem Three.js. |
| `arena/flybody.mjs` | Corpo articulado FlyBody: calcula o ângulo de cada junta a partir do que a mente faz. |
| `arena/app.js` | Cena 3D (Three.js r128 em `vendor/`), câmera, toques e painel. |
| `arena/arena.test.cjs` | Testes de comportamento: `node --test arena/arena.test.cjs`. |
| `tests/arena-body.mjs` | Teste do corpo articulado. Roda no build do Pages, onde o modelo FlyBody é gerado. |

## Corpo articulado

A mosca da arena usa o mesmo corpo anatômico da Virtual Fly: o modelo FlyBody v7 (Vaxenburg et al.), com 68 segmentos e 103 juntas. O arquivo é carregado de `../virtual-fly/data/`, junto com o MuJoCo em WebAssembly, num total de cerca de 12 MB. Aqui o MuJoCo só calcula a **cinemática**, isto é, onde fica cada segmento dados os ângulos. Quem decide os ângulos é `arena/flybody.mjs`:

- **Pernas:** marcha em tripé, com fase de apoio e fase de balanço. Cada pé segue um alvo, e uma cinemática inversa (mínimos quadrados amortecidos) acha os ângulos de coxa, fêmur e tíbia. No apoio, o pé recua exatamente à velocidade do corpo, então fica parado no chão. Nas curvas, os pés giram em torno do tórax.
- **Asas:** usam o padrão real de batimento do FlyBody (3 eixos por asa), em câmera lenta, porque o batimento real tem cerca de 218 Hz. Em repouso, ficam dobradas sobre o abdome.
- **Voo:** as pernas recolhem sob o corpo, os halteres batem em antifase e o corpo levanta o nariz e se inclina nas curvas.
- **Outros movimentos:**
  - a cabeça acompanha as curvas;
  - a probóscide estende e bombeia ao comer ou beber;
  - na limpeza, as patas dianteiras esfregam a cabeça e as traseiras passam sobre as asas;
  - ao dormir, o corpo abaixa;
  - as antenas e o abdome se mexem sempre um pouco.

Se o navegador não conseguir carregar o corpo, a arena usa uma mosca simplificada e avisa no painel.

## Regra central: a mente não vê o mapa

A mente recebe só o que o corpo sente, do ponto de vista dele:

- cheiro em cada antena, separado por identidade (banana, levedura, fruta amarga);
- umidade em cada antena;
- luz em cada olho, à frente e no ambiente;
- proximidade de paredes à esquerda, à frente e à direita;
- gosto ao tocar: açúcar, amargo ou água;
- sombras que crescem à esquerda ou à direita;
- velocidade do próprio corpo e se está voando.

Ela nunca recebe coordenadas, distâncias até alvos ou a posição dos objetos. Um teste garante isso.

## Vontades

| Vontade | Sobe com | Desce com |
|---|---|---|
| Fome | o tempo; mais rápido ao andar e ao voar | comer |
| Sede | o tempo; mais rápido na luz e no voo | beber |
| Sono | tempo acordada e atividade; também sobe à noite | dormir |
| Medo | sombras que se aproximam | passa sozinho em poucos segundos |
| Curiosidade | ficar parada ou entediada | explorar andando |
| Limpeza | o tempo; mais rápido depois de comer | limpar-se |

As vontades competem. A mais forte assume o corpo, com três ajustes:

- **Inércia:** um bônus para o comportamento atual e um tempo mínimo de 2 s, para ela não trocar de ideia a cada instante.
- **Refeição completa:** quem começou a comer ou beber continua até se saciar.
- **Prioridade do medo:** a fuga interrompe qualquer outro comportamento.

Dormindo, ela fica menos sensível: uma sombra distante não a acorda, uma sombra em cima dela acorda. Fome ou sede muito fortes também a acordam.

## Comportamentos (só com os sentidos)

- **Explorar:** anda em retas, faz giros bruscos (sacadas) e pausas, desvia de paredes e desliza ao longo delas.
- **Procurar comida:** compara o cheiro entre as duas antenas e vira para o lado mais forte. Se o cheiro enfraquece com o tempo, gira mais. Desacelera perto da fonte.
- **Comer:** para, estende a probóscide e come.
- **Procurar água e beber:** o mesmo processo, guiado pela umidade.
- **Descansar e dormir:** vira para o lado mais escuro até chegar à sombra (ou até a noite cair), fica imóvel e adormece.
- **Limpar-se:** esfrega as patas dianteiras e passa as traseiras sobre as asas.
- **Fugir:** vira para longe da sombra e decola por 1 a 2 s.
- **Voar por conta própria:**
  - voos espontâneos de exploração, mais frequentes quando ela está entediada;
  - voos de busca quando está com fome ou com sede e quase não sente cheiro ou umidade. No ar, ela segue o gradiente e pousa quando o sinal fica forte.

  A altura varia entre 2 e 5 unidades, e o voo gasta mais energia e água do que andar.

## Aprendizado

Quando prova um alimento, a mosca associa o cheiro ao gosto:

- doce aumenta a atração por aquele cheiro;
- amargo cria aversão imediata.

Depois de provar a fruta amarga, o cheiro dela passa a repelir, mesmo com fome. A memória enfraquece com o tempo, mais devagar durante o sono. O painel mostra o que ela "gosta" ou "evita".

## Interação

- Toque no chão para colocar banana, levedura, fruta amarga ou água, ou para criar uma sombra que assusta.
- Arraste para girar a câmera. Use a roda do mouse ou o gesto de pinça para o zoom.
- "Seguir" faz a câmera acompanhar a mosca. A velocidade do tempo pode ser 1×, 4× ou 16×.
- O estado é salvo no navegador a cada 5 s e ao fechar a página. "Nova" começa com outra mosca. O tempo não corre com a página fechada.

## Limites científicos

É um **modelo etológico de seleção de ação por motivação**, não uma simulação neural. As vontades, os limiares e as velocidades são valores escolhidos à mão, em unidades virtuais, e não foram calibrados com dados de *Drosophila*. Os comportamentos imitam padrões conhecidos de moscas em arenas:

- quimiotaxia bilateral e temporal;
- tigmotaxia (andar junto às paredes);
- sacadas durante a caminhada;
- fuga em resposta a estímulos que se aproximam;
- sono concentrado à noite com limiar de despertar elevado;
- aversão aprendida ao amargo.

Ainda assim, não se deve afirmar realismo neural nem fisiológico. Um caminho possível é ligar estas mesmas entradas sensoriais ao conectoma (`fly/connectome-bridge.js`) no lugar da mente heurística, mantendo os testes como critério de comportamento.
