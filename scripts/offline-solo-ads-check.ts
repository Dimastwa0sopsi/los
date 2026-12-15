import './domstub';
import { strict as assert } from 'node:assert';
import { AdsSystem, AD_HOUR, AD_STORE_KEY } from '../src/game/ads';
import { MemoryStorage } from './memory-storage';

const store = new MemoryStorage();
(globalThis as any).localStorage = store;
const boards = [{ id: 'city1' }, { id: 'city2' }] as any;
const ads = new AdsSystem(boards, []);
assert(ads.place('city1', 'Моё локальное объявление', 'biz', 'Соло'));
const local = store.getItem(AD_STORE_KEY);
assert(local && JSON.parse(local).city1);

ads.setMode('online');
assert.equal(ads.ad('city1'), null, 'в онлайн не попадают локальные щиты');
ads.applyRemote({ city1: { text: 'Серверное объявление', tag: 'auto', who: 'Другой', until: Date.now() + AD_HOUR } });
assert.equal(ads.ad('city1')?.text, 'Серверное объявление');
assert.equal(store.getItem(AD_STORE_KEY), local, 'серверный снимок не затирает одиночный щит');
assert(ads.place('city2', 'Оптимистическая покупка', 'sale', 'Онлайн'));
ads.clear('city1');
assert.equal(store.getItem(AD_STORE_KEY), local, 'покупка и отмена онлайна не пишут в одиночное хранилище');

ads.setMode('solo');
assert.equal(ads.ad('city1')?.text, 'Моё локальное объявление');
assert.equal(ads.ad('city2'), null);
ads.setMode('walk');
assert.equal(ads.ad('city1'), null);
ads.applyRemote({});
ads.update();
assert.equal(store.getItem(AD_STORE_KEY), local, 'прогулка не меняет одиночные объявления');
ads.setMode('solo');
assert.equal(ads.ad('city1')?.text, 'Моё локальное объявление');
console.log('✓ одиночная реклама отдельно от сервера и временной прогулки');
