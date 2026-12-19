# CortaSom

[**Abrir o editor**](https://arthurfred-dev.github.io/cortasom/) · [Como executar](#executar-localmente) · [Processamento de áudio](#processamento-de-áudio)

Encurte pausas em uma narração, compare o resultado com a gravação original e escolha quais cortes manter antes de salvar o WAV. O áudio é processado no navegador e o arquivo de entrada permanece intacto.

**English** · A browser-based silence editor with per-channel RMS analysis, sample-accurate timeline mapping, reversible cuts and PCM WAV export. Try the built-in synthesizer demo without uploading a file.

[![Editor CortaSom com uma faixa de 24 segundos, cinco cortes destacados na forma de onda e a comparação de duração](docs/cortasom.png)](https://arthurfred-dev.github.io/cortasom/)

## Experimente em um minuto

1. Abra o editor e pressione **Espaço**. A faixa estéreo de demonstração é sintetizada localmente por [demo.ts](src/demo.ts).
2. Pressione **A** durante a reprodução para ouvir a mesma passagem com e sem cortes. A régua mostra o tempo original. O relógio acompanha a versão em reprodução.
3. Em **Revisar cortes**, desmarque a primeira pausa e observe a nova duração. Alterar os controles de detecção reinicia a seleção manual.
4. Escolha **Exportar WAV**. A saída sempre usa a versão editada. O volume do player afeta apenas a escuta.

A demonstração padrão passa de 24,00 s para **18,65 s**, com cinco cortes. Para testar com voz, arraste um arquivo para a janela ou clique em **Importar áudio**.

| Controle | Efeito |
| --- | --- |
| Limiar de volume | Define o nível RMS em dBFS abaixo do qual uma janela pode entrar em uma pausa. Diminua se perder sílabas suaves. |
| Pausa mínima | Exige uma sequência contínua de silêncio antes de marcar o corte. Aumente para preservar pausas curtas. |
| Margem do corte | Preserva um intervalo ao lado de cada trecho audível. Uma margem de 80 ms mantém até 160 ms em uma pausa interna. |

As setas esquerda e direita percorrem a versão ativa em passos de um segundo. **Home** volta ao início. Clique no nível de zoom para ver a faixa inteira. Arraste cada controle giratório para cima ou para baixo para mudar o valor, use os botões − e + para ajustes finos ou navegue pelo teclado.

Na faixa estéreo, **L** mostra o canal esquerdo e **R** o direito. **M** identifica a faixa mono. Passe o mouse sobre a onda para ver o tempo original e, nas regiões laranja, a duração dos cortes.

## Executar localmente

Use Node.js 22.12 ou superior na linha 22 e npm.

```sh
npm ci
npm run dev
```

Os comandos abaixo executam os testes do motor de áudio, verificam os tipos e servem a versão de produção.

```sh
npm test
npm run build
npm run preview
```

O Vite gera uma aplicação estática em `dist/` com caminhos relativos. O [workflow de CI](.github/workflows/check.yml) instala as versões do lockfile, executa os testes e compila a aplicação. Na branch `main`, o GitHub Actions publica o resultado no GitHub Pages após essas verificações.

## Processamento de áudio

**Análise** · A Web Audio API decodifica o arquivo a 44,1 kHz. [dsp.ts](src/dsp.ts) calcula o pico e a raiz da média dos quadrados (RMS) em janelas de 441 amostras por canal. O maior RMS entre os canais decide se a janela é silenciosa. Isso preserva uma voz gravada em um único lado e evita o cancelamento de sinais em oposição de fase. Os controles reutilizam esses valores.

**Edição** · O motor agrupa janelas consecutivas abaixo do limiar, verifica a duração mínima e desconta as margens. Cada trecho preservado recebe um início e um fim na origem e um deslocamento na saída. Uma busca binária converte o cursor entre as duas versões em tempo logarítmico no número de trechos. Um salto para dentro de uma região removida leva à próxima emenda.

**Escuta e exportação** · [player.ts](src/player.ts) usa o relógio do contexto de áudio para sincronizar o cursor. A prévia editada e a exportação compartilham o mesmo buffer com rampas de até 4 ms nas bordas dos cortes. [wav.ts](src/wav.ts) intercala os canais, limita os valores à escala do formato e grava PCM de 16 bits em um contêiner RIFF/WAVE.

Os [testes](test/dsp.test.ts) cobrem pausas nas extremidades, áudio totalmente silencioso, canais em oposição de fase, rampas, cabeçalho e ordem das amostras no WAV. Um teste compara as duas linhas do tempo em 256 combinações de cortes.

## Limites

- Use arquivos mono ou estéreo de até 48 MiB e 5 minutos. O navegador define os codecs de entrada. O áudio é decodificado por inteiro antes da verificação de duração, o que pode exigir bastante memória.
- A detecção mede energia sonora. Ruído constante e música de fundo podem mascarar pausas. Escute a prévia antes de exportar.
- O WAV é salvo a 44,1 kHz sem os metadados do arquivo original. Recarregar a página encerra a sessão.

A interface usa [Lucide](public/licenses/lucide.txt), [DM Sans](public/licenses/dm-sans.txt) e [IBM Plex Mono](public/licenses/ibm-plex-mono.txt), empacotados junto com a aplicação.
