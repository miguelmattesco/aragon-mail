// The comparison is local. Render the exact template bodies with checkout links disabled.
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {strict as assert} from 'node:assert';
import {messages} from './v2.mjs';
const old = JSON.parse(readFileSync(new URL('v1.json', import.meta.url)));
const dir = new URL('dist/', import.meta.url);
mkdirSync(dir, {recursive: true});
const write = (file, data) => writeFileSync(new URL(file, dir), data);
const escape = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const entries = [
  [
    'Retomada',
    'O botão leva direto à etapa em que a pessoa parou. A V2 deixa claro que ela não precisa repetir o questionário.',
    [
      'Seu Magnesium Breeze ainda está no carrinho',
      'Volte direto à sua seleção.',
      'Precisou dar uma pausa?',
      'Você escolheu Magnesium Breeze, mas ainda não concluiu o pedido. Com um clique, você volta ao ponto em que parou.',
      'Continuar o pedido →',
    ],
    [
      'Seu link direto para Magnesium Breeze',
      'Sua seleção está salva. Você não precisa repetir o quiz.',
      'Sua seleção continua aqui.',
      'Com um clique você volta ao checkout. Não precisa preencher o questionário de novo.',
      'Magnesium Breeze · Creme de magnésio · 60 g por pote',
      'Ir para o checkout →',
      'Garantia de reembolso de 180 dias a partir da entrega',
    ],
    [
      'Your direct link to Magnesium Breeze',
      'Your selection is saved. You don’t need to retake the quiz.',
      'Your selection is still here.',
      'One click takes you back to checkout. You don’t need to fill in the questionnaire again.',
      'Magnesium Breeze · Magnesium cream · 60 g per jar',
      'Continue to checkout →',
      '180-day money-back guarantee from delivery',
    ],
  ],
  [
    'Compra avulsa',
    'A V1 pedia que a pessoa reconsiderasse o kit. A V2 explica que um pote basta para experimentar e que nenhum kit gera cobrança recorrente.',
    [
      'Um pote ou logo um kit?',
      'Veja como conferir sua seleção antes de comprar.',
      'Qual quantidade combina com você?',
      'Quer experimentar Magnesium Breeze primeiro? Então basta um pote de 60 g. Se preferir ter um estoque em casa, pode economizar por pote no kit. Na última etapa, você vê sua seleção e o preço total com frete.',
      'Conferir minha seleção →',
    ],
    [
      'Um pote para experimentar, sem assinatura',
      'Você compra uma vez e decide se quer pedir de novo.',
      'Olá,',
      'Quer saber primeiro como é a sensação de Magnesium Breeze na pele? Um pote de 60 g basta para começar.',
      'Você não faz uma assinatura. Isso também vale para os kits de 3 e 6 potes. Só enviaremos mais produtos se você fizer outro pedido.',
      'Conferir seleção e preço →',
      'Algo deu errado no pagamento? Responda a este e-mail contando em que ponto você não conseguiu avançar.',
    ],
    [
      'One jar to try, no subscription',
      'You order once and decide whether to reorder.',
      'Hello,',
      'Want to know how Magnesium Breeze feels on your skin first? One 60 g jar is enough to start.',
      'You’re not signing up for a subscription. That goes for the 3- and 6-jar sets too. We only send you more when you reorder.',
      'Check selection and price →',
      'Did something go wrong with payment? Reply to this email and tell us where you got stuck.',
    ],
  ],
  [
    'Garantia',
    'A V1 perguntava se havia dúvidas. A V2 responde a uma delas com prazo, procedimento e forma de reembolso.',
    [
      'Ainda tem alguma dúvida sobre Magnesium Breeze?',
      'Basta responder a este e-mail.',
      'Como podemos ajudar?',
      'Está em dúvida sobre a quantidade ou tem alguma pergunta sobre o frete? Responda diretamente a este e-mail. Nossa equipe terá prazer em ajudar.',
      'Voltar ao carrinho →',
    ],
    [
      'E se o creme não for para mim?',
      'Os 180 dias contam da entrega. Para pedir o reembolso, basta enviar um e-mail com o número do pedido.',
      '180 dias para experimentar',
      'Você só vai saber como é a sensação de Magnesium Breeze nas suas pernas quando experimentar o creme.',
      'Sua garantia de reembolso',
      'Não ficou satisfeito? Em até 180 dias a partir da entrega, envie um e-mail com o número do pedido para support@gentle-formula.com.',
      'Devolvemos o valor integral pelo meio de pagamento original.',
      'Experimentar agora →',
      'Ver a garantia de reembolso',
    ],
    [
      'What if the cream isn’t right for me?',
      'The 180 days start at delivery. To get a refund, just email us your order number.',
      '180 days to try it',
      'You’ll only know how Magnesium Breeze feels on your legs once you try the cream yourself.',
      'Your money-back guarantee',
      'Not satisfied? Email your order number to support@gentle-formula.com within 180 days of delivery.',
      'We refund the full amount to your original payment method.',
      'Try it now →',
      'View the money-back guarantee',
    ],
  ],
  [
    'Cena cotidiana',
    'A V1 abria com o último lembrete. A V2 começa pela marca da meia no tornozelo e mostra como usar o creme no fim do dia.',
    [
      'Seu último lembrete sobre Magnesium Breeze',
      'Aqui está mais uma vez o link para o carrinho.',
      'Quer concluir o pedido?',
      'Aqui está novamente o link direto para sua seleção. Confira com calma a quantidade, o endereço de entrega e o preço total. Se mudou de ideia, não precisa fazer nada. Este é nosso último lembrete sobre este carrinho.',
      'Ver meu pedido →',
    ],
    [
      'Quando as meias deixam marcas no fim do dia',
      'Um último abraço da Gentle Formula e seu link direto para o checkout.',
      'Olá,',
      'Você tira as meias e, muito tempo depois, ainda vê a marca no tornozelo. Parece familiar?',
      'Nesse momento, reserve alguns minutos para suas pernas. Eleve os pés e massageie suavemente com Magnesium Breeze.',
      'O creme é absorvido rapidamente e não deixa sensação de peso na pele.',
      'Voltar à minha seleção →',
      'Um abraço, equipe Gentle Formula',
      'P.S. Este foi nosso último lembrete. Se ainda tiver alguma dúvida, pode nos responder a qualquer momento.',
    ],
    [
      'When socks leave marks in the evening',
      'One last note from Gentle Formula and your direct link to checkout.',
      'Hello,',
      'You take off your socks and can still see the mark on your ankle long afterwards. Sound familiar?',
      'Take a few minutes for your legs at that moment. Put your feet up and gently massage in Magnesium Breeze.',
      'The cream absorbs quickly and doesn’t leave your skin feeling heavy.',
      'Back to my selection →',
      'Warm regards, your Gentle Formula team',
      'P.S. This was our last reminder. If you still have any questions, you can reply at any time.',
    ],
  ],
];
const imgs = new Set();
const preview = m => m.body.match(/<div style="display:none[^>]+>([^<]+)</)[1].split('&zwnj;')[0];
for (const group of [old, messages]) {
  assert.deepEqual(
    group.map(m => m.hour),
    [1, 8, 24, 48],
  );
  for (const m of group) {
    assert.equal(m.body.match(/href="{{event.recoveryUrl}}"/g)?.length, 1);
    assert.equal(m.body.match(/{{/g)?.length, 1);
    assert.ok(preview(m) && m.subject.length <= 55);
    for (const end of ['legal-notice', 'privacy-policy', 'mailto:support@gentle-formula.com'])
      assert.ok(m.body.includes(end));
    for (const match of m.body.matchAll(/src="([^"]+)"/g)) imgs.add(match[1]);
    for (const tag of ['table', 'tr', 'td', 'div', 'a', 'p'])
      assert.equal(m.body.split('<' + tag).length, m.body.split('</' + tag + '>').length);
  }
}
assert.equal(imgs.size, 1);
write('v2.json', JSON.stringify(messages, null, 2));
const english = entries
  .map((e, i) =>
    [
      messages[i].subject + ' (' + messages[i].subject.length + ')',
      ...e[4],
      ...(i === 1 ? ['Warm regards, your Gentle Formula team'] : []),
    ].join('\n\n'),
  )
  .join('\n\n---\n\n');
write('english.txt', english);
function card(m, i, v) {
  const translated = entries[i][v + 2].slice();
  if (v === 0 || i === 1) translated.push('Um abraço, equipe Gentle Formula');
  const [pt, sub, ...paras] = translated;
  const body = m.body.replaceAll(/href="[^"]+"/g, 'aria-disabled="true"');
  const meta = (subject, pre) =>
    `<div class="meta"><strong>${escape(subject)}</strong><span>${escape(pre)}</span></div>`;
  return `<section class="v${v}"><div class="label">${v ? 'V2 · Revisada' : 'V1 · Anterior'}<small>${m.subject.length} caracteres em alemão</small></div>
  <article lang="de">${meta(m.subject, preview(m))}${body}</article>
  <article lang="pt-BR" hidden>${meta(pt, sub)}<div class="trad">${paras.map(t => '<p class="' + (t.endsWith('→') ? 'cta' : '') + '">' + escape(t) + '</p>').join('')}</div></article></section>`;
}
const doc = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Magnesium Breeze · Recuperação de checkout</title>
<style>
*{box-sizing:border-box}body{margin:0;font:15px/1.45 var(--font-sans,Arial,sans-serif);color:var(--foreground,#202c3e)}main{max-width:1140px;margin:auto}nav,.options,.label{display:flex;align-items:center;gap:6px;flex-wrap:wrap}nav{justify-content:space-between;padding-bottom:12px;border-bottom:1px solid var(--border,#ddd)}
button{font:inherit;font-size:14px;font-weight:600;padding:8px 12px;border-radius:8px;cursor:pointer;background:transparent;color:inherit;border:1px solid var(--border,#cad3dc)}button[aria-pressed=true]{background:#124b87;color:white;border-color:#124b87}
.note{margin:14px 0;font-size:15px}.pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;align-items:start}.label{font-weight:bold;justify-content:space-between;margin-bottom:6px}.label small{font-size:11px;font-weight:400;opacity:.78}
article{background:white;color:#1b3048;border-radius:10px;overflow:hidden;border:1px solid #cdd6df;overflow-wrap:anywhere}article a{cursor:default}.v1 article[lang=de] a:not([style]){color:#164b95;text-decoration:underline}.v1 article[lang=de] table{border-spacing:2px}.meta{padding:13px 15px;border-bottom:1px solid #dae1e8;background:#f2f5f8;min-height:118px;font-size:16px}.v1 .meta{background:#f5f5f5}.meta span{display:block;font-size:13px;color:#536578;margin-top:4px}.trad{padding:2px 16px;font-size:16px}.cta{color:#084888;font-weight:600}
footer{margin:12px 0;font-size:12px;opacity:.8} [hidden]{display:none!important}
@media(max-width:580px){.pair{grid-template-columns:minmax(0,1fr)}nav{gap:10px}.meta{min-height:0}button{padding:7px 10px}}
</style><main>
<nav><div class="options">${messages.map((m, i) => '<button data-i="' + i + '" aria-pressed="' + (i === 0) + '">' + m.hour + ' h</button>').join('')}</div>
<div class="options"><button data-l="de" aria-pressed="true">Alemão</button><button data-l="pt-BR" aria-pressed="false">Português</button></div></nav>
${entries.map(([t, desc], i) => `<div class="stage" ${i ? 'hidden' : ''}><div class="note"><b>${t}.</b> ${desc}</div><div class="pair">${card(old[i], i, 0)}${card(messages[i], i, 1)}</div></div>`).join('')}
<footer>Magnesium Breeze · Gentle Formula · Prévia dos modelos, com links inativos. O Aragon Mail acrescenta o descadastro ao enviar. A tradução cobre a mensagem comercial.</footer>
</main><script>
for(const button of document.querySelectorAll('button')) button.onclick=()=>{
 for(const b of button.parentElement.children)b.setAttribute('aria-pressed',String(b===button));
 if(button.dataset.i!==undefined) document.querySelectorAll('.stage').forEach((stage,j)=>stage.hidden=String(j)!==button.dataset.i);
 else document.querySelectorAll('article').forEach(a=>a.hidden=a.lang!==button.dataset.l);
};
</script></html>`;
write('comparativo.html', doc);
console.log('8 templates checked. Original and revision each have one recovery link per message.');
