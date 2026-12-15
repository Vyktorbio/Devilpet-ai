# Arena de adestramento MaleCNS (experimental)

A arena inicia com a rede MaleCNS e mantém a Arena livre como opção explícita. O modelo de corpo fica em MuJoCo. Banana e levedura são rótulos das fontes de dois estímulos olfativos diferentes, não modelos das moléculas dos alimentos.

1. Aguarde “Rede ativa” e use **Medir A e B sem prêmio** para registrar a referência.
2. Selecione A, use **Parear com recompensa** algumas vezes e meça A e B novamente.
3. Use **Zerar treino** para restaurar os pesos e repetir premiando B. O treino é mantido só na sessão.

A regra experimental modifica conexões KC → MBON anotadas quando há atividade durante o pareamento; a atividade dopaminérgica é modelada a partir de PAM08. A exibição compara o perfil da rede sem prêmio e não roteiriza locomoção. Houve mudança no perfil de A e também em B no teste local; não há evidência de preferência seletiva ou de deslocamento aprendido.

A geração dos ativos continua no workflow de Pages. Com os ativos já gerados, valide com:

    node tests/conditioning.mjs _site/virtual-fly
    node tests/conditioning-worker.mjs _site/virtual-fly

O mapa de treino foi derivado de MaleCNS v1.0 (CC BY 4.0), alinhado aos índices da rede publicada. Veja `virtual-fly/ATTRIBUTION.md` para fonte e atribuição.
