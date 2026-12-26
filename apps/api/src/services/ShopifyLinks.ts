import {randomUUID} from 'node:crypto';
import type {Request, Response} from 'express';
import {Parser} from 'htmlparser2';
import {API_URI} from '../app/constants.js';
import {prisma} from '../database/prisma.js';
import {buyerHash} from './ShopifySync.js';

function isStoreLink(value: string) {
  try {
    const url = new URL(value);
    const hosts = (process.env.SHOPIFY_LINK_HOSTS ?? '').split(',').map(h => h.trim());
    return (
      url.protocol === 'https:' &&
      !url.port &&
      !url.username &&
      !url.password &&
      hosts.includes(url.hostname) &&
      !/unsubscribe|opt[-_]?out|preferences|\/account|password|\/policies|privacy|mailto:/i.test(value)
    );
  } catch {
    return false;
  }
}

// Replace href only, preserving email-client-specific markup, tracking parameters and signed checkout URLs.
export async function tagShopLinks(html: string, projectId: string, emailId: string, recipient: string) {
  if (projectId !== process.env.SHOPIFY_PROJECT_ID || !process.env.SHOPIFY_LINK_HOSTS) return html;
  const targets = new Map<string, string>();
  let inAnchor = false,
    position = 0,
    output = '';
  const parser = new Parser({
    onopentagname(name) {
      inAnchor = name === 'a';
    },
    onattribute(name, value, quote) {
      if (!inAnchor || name !== 'href' || !quote || !isStoreLink(value)) return;
      const id = targets.get(value) ?? randomUUID();
      targets.set(value, id);
      output += html.slice(position, parser.startIndex) + 'href="' + API_URI + '/store-link/' + id + '"';
      position = parser.endIndex;
    },
  });
  parser.end(html);
  if (!targets.size) return html;
  const hash = buyerHash(projectId, recipient);
  await prisma.shopifyLink.createMany({
    data: [...targets].map(([destination, id]) => ({id, destination, emailId, buyerHash: hash})),
  });
  return output + html.slice(position);
}

export async function followStoreLink(req: Request, res: Response) {
  res.set({
    'Cache-Control': 'private, no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow',
  });
  const id = String(req.params.id);
  if (!/^[a-f0-9-]{36}$/.test(id)) return res.sendStatus(404);
  const link = await prisma.shopifyLink.findUnique({
    where: {id},
    include: {email: {select: {projectId: true, sentAt: true, simulated: true}}},
  });
  if (!link || !isStoreLink(link.destination) || link.email.projectId !== process.env.SHOPIFY_PROJECT_ID)
    return res.sendStatus(404);
  const preview = /prefetch|preview|bot\b|crawler|spider|scanner|safelinks/i.test(
    [req.get('user-agent'), req.get('purpose'), req.get('sec-purpose')].join(' '),
  );
  if (req.method === 'GET' && !preview && link.email.sentAt && !link.email.simulated) {
    const {emailId, buyerHash} = link;
    await prisma.shopifyClick
      .create({data: {projectId: link.email.projectId, emailId, buyerHash}})
      .catch(() => console.warn('Store click recording failed'));
  }
  return res.redirect(302, link.destination);
}
