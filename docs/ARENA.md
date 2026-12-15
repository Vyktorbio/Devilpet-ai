# Arena: a mosca com vontades próprias

`arena/` é uma página independente em que a Diabinha vive sozinha numa arena circular. Ela se move por conta própria e escolhe o que fazer de acordo com o que sente e com o que quer naquele momento. A arena e o laboratório usam as mesmas malhas e articulações do FlyBody v7. O seletor permite acompanhar a mesma anatomia na arena livre ou iniciar um ensaio com a rede MaleCNS e a física MuJoCo.

Abra `arena/index.html` por um servidor local, por exemplo `python3 -m http.server` na raiz do repositório, ou na versão publicada no GitHub Pages, em `/arena/`.

## Arquivos

| Arquivo | Função |
|---|---|
| `arena/world.js` | Mundo (comida, água, sombra, dia e noite, ameaças), órgãos dos sentidos e corpo. Não usa DOM nem Three.js. |
| `arena/mind.js` | Mente: vontades, escolha do comportamento, aprendizado de cheiros e memória salva. Não usa DOM nem Three.js. |
| `arena/app.js` | Cena 3D (Three.js r128 em `vendor/`), mosca animada, câmera, toques e painel. |
| `arena/arena.test.cjs` | Testes de comportamento: `node --test arena/arena.test.cjs`. |

## Regra central: a mente não vê o mapa

A mente recebe só o que o corpo sente, do ponto de vista dele:

- cheiro em cada antena, separado por identidade (banana, levedura, fruta amarga);
- umidade em cada antena;
- luz em cada olho, à frente e no ambiente;
- proximidade de paredes à esquerda, à frente e à direita;
- gosto ao tocar: açúcar, amargo ou água;
- sombras que crescem à esquerda ou à direita;
- velocidade e giro do próprio corpo, se está voando e a altura em relação ao chão.

Ela nunca recebe coordenadas, distâncias até alvos ou a posição dos objetos. Um teste garante isso.

## Vontades

| Vontade | Sobe com | Desce com |
|---|---|---|
| Fome | o tempo; mais rápido ao andar e ao voar | comer |
| Sede | o tempo; mais rápido na luz e no voo | beber |
| Sono | tempo acordada e atividade; sobe à noite e um pouco no pico de luz (sesta) | dormir |
| Medo | sombras que se aproximam | passa sozinho em poucos segundos |
| Curiosidade | ficar parada ou entediada; mais depressa ao amanhecer e ao entardecer | explorar andando |
| Limpeza | o tempo; mais rápido depois de comer | limpar-se |

As vontades competem. A mais forte assume o corpo, com três ajustes:

- **Inércia:** um bônus para o comportamento atual e um tempo mínimo de 2 s, para ela não trocar de ideia a cada instante.
- **Refeição completa:** quem começou a comer ou beber continua até se saciar.
- **Prioridade do medo:** a fuga interrompe qualquer outro comportamento.

Dormindo, ela fica menos sensível: uma sombra distante não a acorda, uma sombra em cima dela acorda. Fome ou sede muito fortes também a acordam.

## Comportamentos (só com os sentidos)

- **Explorar:** anda em retas, faz giros bruscos (sacadas) e pausas, desvia de paredes e desliza ao longo delas.
- **Procurar comida:** compara o cheiro entre as duas antenas e vira para o lado mais forte. Se o cheiro enfraquece com o tempo, gira mais. Desacelera perto da fonte. Sem nenhum cheiro por alguns segundos, decola para procurar.
- **Busca local:** se a comida some enquanto ela ainda tem fome, volta ao ponto onde comeu e faz laços em volta dele. Ela não recebe a posição: soma os próprios giros e deslocamentos (integração de caminho), com um pequeno erro que cresce com a distância. Depois de uns 40 s, desiste e sai voando.
- **Comer:** para, estende a probóscide e come.
- **Procurar água e beber:** o mesmo processo, guiado pela umidade.
- **Descansar e dormir:** vira para o lado mais escuro até chegar à sombra (ou até a noite cair), fica imóvel e adormece.
- **Limpar-se:** primeiro as patas dianteiras passam pela cabeça, depois as traseiras varrem as asas, na ordem de frente para trás descrita em drosófilas.
- **Voar:** de dia e com energia, decola de vez em quando (mais quando está entediada) ou para procurar comida e água. O voo alterna retas e sacadas: giros rápidos de décimos de segundo, para o lado oposto à parede que cresce na visão. Ao sentir cheiro ou umidade, vira para o lado mais forte e estica o voo enquanto o sinal sobe; quando o sinal fica forte, pousa. Não voa no escuro nem exausta.
- **Fugir:** vira para longe da sombra e decola por 1 a 2 s.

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

A arena livre é um **modelo etológico de seleção de ação por motivação**, não uma simulação neural. As vontades, os limiares e as velocidades são valores escolhidos à mão, em unidades virtuais, e não foram calibrados com dados de *Drosophila*. Os comportamentos imitam padrões conhecidos de moscas em arenas:

- quimiotaxia bilateral e temporal;
- voo em retas e sacadas, com pouso guiado por cheiro;
- busca local em volta de comida recém-perdida, por integração de caminho;
- limpeza de frente para trás;
- atividade concentrada no amanhecer e no entardecer;
- tigmotaxia (andar junto às paredes);
- sacadas durante a caminhada;
- fuga em resposta a estímulos que se aproximam;
- sono concentrado à noite com limiar de despertar elevado;
- aversão aprendida ao amargo.

Ainda assim, não se deve afirmar realismo neural nem fisiológico.

## Movimento do corpo na arena livre

A caminhada usa os ângulos reconstruídos de uma drosófila filmada andando sobre uma esfera. O FlyGym 2.1.0 fornece um ciclo para cada par de pernas, com 200 amostras por ciclo. A arena interpola sete ângulos por perna e combina as pernas em dois tripés. O MuJoCo aplica os ângulos no FlyBody v7 com os pivôs, eixos, limites e segmentos distais do modelo. A orientação e a altura do tórax acompanham os pontos de apoio dos tarsos.

Os passos gravados não empurram o chão num ritmo uniforme, e a esfera em que a mosca andava fazia os pés escorregarem para os lados. A arena corrige isso de duas formas:

- **Fase remapeada:** a fase do ciclo é reajustada para que o tripé de apoio recue em ritmo constante. Um ciclo completo cobre `WALK_STRIDE` (1,74 unidades), e a cadência do mundo usa esse valor.
- **Pés travados:** cada tarso de apoio fica no ponto onde tocou o chão. Uma pequena correção por mínimos quadrados amortecidos ajusta os sete ângulos da perna para mantê-lo ali.

No teste, o deslize mediano dos pés carregados cai de cerca de 50% para menos de 5% da velocidade do corpo. Girar no lugar também gera passos.

A tela desenha o corpo entre dois passos da simulação (30 Hz), e a rotação tem inércia, por isso o movimento não dá saltos. Em voo, o corpo inclina o nariz para cima e se inclina para dentro das curvas. As pernas se recolhem na subida e se estendem antes do pouso. A trajetória gravada da asa é desenhada a 19 batidas por segundo: a frequência real, de cerca de 200 Hz, não aparece a 60 quadros por segundo.

O controlador da arena determina a velocidade e a direção. A marcha é uma reprodução cinemática dos passos. A dinâmica sob forças musculares e os eventos dos neurônios motores são calculados no modo MaleCNS. A abertura da probóscide e o gesto de limpeza na arena livre são aproximações.

Fonte dos passos e convenções dos eixos no [FlyGym 2.1.0](https://github.com/NeLy-EPFL/flygym/tree/ca65a510c2afe6ac61c51df4f274c8d190c2f95f/src/flygym_demo/complex_terrain).

## Rede MaleCNS

O modo neural transfere os três arquivos de pesos e conexões sob demanda (cerca de 205 MB). O worker do laboratório inicia o corpo no chão, na posição e direção atuais, com um anel de paredes físicas. A iluminação e a sombra da arena são amostradas em cada olho. As pernas mantêm as aferências de joelho do laboratório; a rede envia eventos à periferia motora e a física devolve a pose dos segmentos. O relógio mostra tempo físico simulado em milissegundos.

No ensaio neural, os estímulos disponíveis são iluminação de cada olho e sombra no chão. Alimento, sede, olfato, aprendizagem de cheiros e marcha em tripé da arena livre pertencem ao controlador comportamental. Ao sair da rede, a arena livre retoma a mosca e as memórias anteriores.

Com WebGL, a cena é tridimensional. Sem WebGL, o navegador projeta os triângulos da mesma anatomia em uma vista dorsal por software. A miniatura mostra a posição da mosca, a região sombreada, os alimentos e a água. Toque nela para alternar entre acompanhamento e visão geral.

A publicação gera `virtual-fly/data/body/arena-rig.json` a partir da hierarquia e da postura terrestre do modelo MuJoCo. Para testar todas as vistas localmente, sirva o conteúdo do artefato de Pages, incluindo os dados gerados pelo workflow.
