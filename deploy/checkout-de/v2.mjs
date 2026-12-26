const productImage =
  'https://cdn.shopify.com/s/files/1/0749/0427/3144/files/magnesiumbreeze-hero-clean.jpg?v=1797952155';
const shop = 'https://gentle-formula.com/policies/';
const support = 'support@gentle-formula.com';
const recovery = '{{event.recoveryUrl}}';
const blue = '#07488c';
const ink = '#142e4c';
const text = 'font-family:Arial,Helvetica,sans-serif;font-size:17px;line-height:26px;color:' + ink;
const table = '<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0">';
const p = s => `<p style="margin:0 0 17px;${text}">${s}</p>`;
const title = s =>
  `<h1 style="font-family:Georgia,serif;font-weight:normal;text-wrap:balance;font-size:30px;line-height:36px;color:#133660;margin:0 0 14px">${s}</h1>`;
const link = (url, label) => `<a href="${url}" style="color:${blue};text-decoration:underline">${label}</a>`;
const button = label =>
  `${table}<tr><td bgcolor="${blue}" align="center" style="border-radius:8px"><a href="${recovery}" style="display:block;padding:16px 8px;color:#ffffff;font:bold 18px/24px Arial,sans-serif;text-decoration:none">${label} &rarr;</a></td></tr></table>`;
const sign = 'Herzliche Grüße<br>Ihr Team von Gentle Formula';

function mail(hour, subject, preview, html, branded = false) {
  const header = branded
    ? `<tr><td align="center" style="font:bold 14px/21px Arial,sans-serif;letter-spacing:3px;color:${blue};border-top:5px solid ${blue};padding:18px 0">GENTLE FORMULA</td></tr>`
    : '';
  const footer = `Praxis Global LLC · 8200 NW 41st Street, 2nd Floor<br>Doral, FL 33166, USA<br>${link('mailto:' + support, support)}<br>${link(shop + 'legal-notice', 'Impressum')} &nbsp;·&nbsp; ${link(shop + 'privacy-policy', 'Datenschutz')}`;
  return {
    hour,
    subject,
    body: `<div lang="de" style="overflow-wrap:break-word;max-width:540px;margin:0 auto;background-color:#ffffff;${text}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all">${preview}${'&zwnj;&nbsp;'.repeat(65)}</div>
${table}${header}<tr><td style="padding:${branded ? '0' : '20px'} 18px 20px;${text}">${html}</td></tr>
<tr><td style="border-top:1px solid #d7e1eb;padding:15px 18px;font:13px/20px Arial,sans-serif;color:#52657b">${footer}</td></tr></table></div>`,
  };
}

export const messages = [
  mail(
    1,
    'Ihr direkter Link zu Magnesium Breeze',
    'Ihre Auswahl ist gespeichert. Sie müssen das Quiz nicht wiederholen.',
    `${title('Ihre Auswahl ist noch da.')}
${p('Mit einem Klick sind Sie wieder an der Kasse. Den Fragebogen müssen Sie nicht erneut ausfüllen.')}
${table}<tr><td width="39%" style="vertical-align:middle"><img alt="Magnesium Breeze" width="170" style="display:block;border:0;width:100%;max-width:170px;height:auto" src="${productImage}"></td>
<td style="padding:8px 0 8px 14px;${text}"><strong>Magnesium Breeze</strong><br><span style="font-size:15px;line-height:22px">Magnesiumcreme<br>60 g pro Tiegel</span></td></tr>
<tr><td colspan="2" height="18"></td></tr></table>
${button('Weiter zur Kasse')}
<p style="text-align:center;font:15px/22px Arial,sans-serif;color:#345573;margin:13px 0 0">180 Tage Geld-zurück-Garantie ab Lieferung</p>`,
    true,
  ),
  mail(
    8,
    'Ein Tiegel zum Ausprobieren – ohne Abo',
    'Sie bestellen einmal und entscheiden selbst, ob Sie nachbestellen.',
    p('Guten Tag,') +
      p(
        'Sie möchten erst wissen, wie sich Magnesium Breeze auf Ihrer Haut anfühlt? Dann reicht für den Anfang ein Tiegel mit 60 g.',
      ) +
      p(
        '<strong>Sie schließen kein Abo ab.</strong> Das gilt auch für das 3er- und das 6er-Set. Wir schicken Ihnen erst wieder etwas, wenn Sie selbst nachbestellen.',
      ) +
      p(link(recovery, 'Auswahl und Preis prüfen →')) +
      p(
        'Ist beim Bezahlen etwas schiefgegangen? Antworten Sie einfach auf diese E-Mail und schreiben Sie uns kurz, an welcher Stelle Sie nicht weiterkamen.',
      ) +
      p(sign),
  ),
  mail(
    24,
    'Und wenn die Creme nicht zu mir passt?',
    'Die 180 Tage zählen ab Lieferung. Für die Erstattung genügt eine E-Mail mit Ihrer Bestellnummer.',
    `${title('180 Tage zum Ausprobieren')}
${p('Wie sich Magnesium Breeze auf Ihren Beinen anfühlt, wissen Sie erst, wenn Sie die Creme selbst ausprobieren.')}
${table}<tr><td bgcolor="#edf5fc" style="padding:18px;border-left:4px solid #1766ac;${text}">
<strong style="font-size:20px;line-height:26px">Ihre Geld-zurück-Garantie</strong>
<p style="margin:10px 0 0">Nicht zufrieden? Schreiben Sie uns <strong>innerhalb von 180 Tagen ab Lieferung</strong> eine E-Mail mit Ihrer Bestellnummer an ${link('mailto:' + support, support)}.</p>
<p style="margin:12px 0 0">Wir erstatten Ihnen den vollen Betrag auf dem ursprünglichen Zahlungsweg.</p></td></tr>
<tr><td height="20"></td></tr></table>
${button('Jetzt ausprobieren')}
<p style="text-align:center;font:14px/22px Arial,sans-serif;margin:14px 0 0">${link(shop + 'refund-policy', 'Zur Geld-zurück-Garantie')}</p>`,
    true,
  ),
  mail(
    48,
    'Wenn die Socken abends Abdrücke hinterlassen',
    'Ein letzter Gruß von Gentle Formula und Ihr direkter Link zur Kasse.',
    p('Guten Tag,') +
      p('Sie ziehen die Socken aus und sehen noch lange danach den Abdruck am Knöchel. Kommt Ihnen das bekannt vor?') +
      p(
        'Nehmen Sie sich in diesem Moment ein paar Minuten für Ihre Beine. Legen Sie die Füße hoch und massieren Sie Magnesium Breeze sanft ein.',
      ) +
      p('Die Creme zieht schnell ein und hinterlässt kein schweres Gefühl auf der Haut.') +
      p(link(recovery, 'Zurück zu meiner Auswahl →')) +
      p(sign) +
      p('P. S. Das war unsere letzte Erinnerung. Wenn Sie noch eine Frage haben, können Sie uns jederzeit antworten.'),
  ),
];
