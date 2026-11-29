// The auction interface is deliberately removed from the live client.
import { readFileSync, existsSync } from 'node:fs';
import { strict as assert } from 'node:assert';
assert(!existsSync('src/ui/AuctionPanel.tsx'));
assert(!readFileSync('src/ui/Panels.tsx','utf8').includes('AuctionPanel'));
assert(!readFileSync('server/server.js','utf8').includes("m.type === 'auction_list'"));
console.log('✓ аукционный интерфейс и сетевой каталог отключены');
