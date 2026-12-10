import { expect, test, type Page } from '@playwright/test';
import { installEmptyPublicMap } from '../fixtures/empty-public-map';
import { es } from '../../src/app/locales/es';
import { readFileSync } from 'node:fs';
const [fr,de,nl,da]=['fr','de','nl','da'].map(code=>JSON.parse(readFileSync(new URL('../../src/app/locales/'+code+'.json',import.meta.url),'utf8')) as Record<string,string>);
const locales = [{code:'en',name:'English',messages:null},{code:'es',name:'Español',messages:es},{code:'fr',name:'Français',messages:fr},{code:'de',name:'Deutsch',messages:de},{code:'nl',name:'Nederlands',messages:nl},{code:'da',name:'Dansk',messages:da}];
const text = (locale:typeof locales[number],key:string) => locale.messages ? (locale.messages as Record<string,string>)[key] ?? key : key;
async function select(page:Page, name:string){await page.locator('.language-action').click();await page.locator('#shared-language-menu').getByRole('button',{name,exact:true}).click();await expect(page.locator('#shared-language-menu')).toHaveCount(0);}
async function setup(page:Page){
  await page.route('https://**/*',route=>route.abort());
  await installEmptyPublicMap(page,'synthetic-public-translation');
  await page.route('**/api/**',route=>{
    const path=new URL(route.request().url()).pathname;
    if(!path.startsWith('/api/'))return route.fallback();
    if(!['GET','HEAD'].includes(route.request().method()))return route.abort();
    if(path==='/api/community/capabilities')return route.fulfill({json:{enabled:true,types:['facility','evidence','correction','duplicate','privacy_removal']}});
    if(path==='/api/v2/releases'){
      const profile=new URL(route.request().url()).searchParams.get('profile');
      return route.fulfill({json:{api_version:'v2',data:profile==='official'?[{release_id:'synthetic-public-translation',created_at:'2026-10-31T00:00:00Z'}]:[],meta:{profile}}});
    }
    if(path.startsWith('/api/v2/'))return route.fallback();
    return route.fulfill({status:404,json:{}});
  });
  await page.addInitScript(()=>{(window as unknown as {SwaggerUIBundle:unknown}).SwaggerUIBundle=Object.assign((options:{onComplete?:()=>void})=>{queueMicrotask(()=>options.onComplete?.());return{unmount(){}};},{presets:{apis:{}}});});
}

test('all six languages render localized About, FAQ and landing pages',async({page})=>{
  test.setTimeout(90_000);await setup(page);await page.goto('./#/about');
  const technology='We collect records from public registers, licensing lists and inspection reports. We save where each file came from and when we downloaded it.';
  const tools='We use Python to collect and process data. PostgreSQL, with PostGIS, stores the records and supports searches by location.';
  const contributions='A moderator reviews posts and replies before they appear. Updates to facility records go through a separate evidence review.';
  for(const locale of locales){
    await page.goto('./#/about');await select(page,locale.name);await expect(page.locator('html')).toHaveAttribute('lang',locale.code);
    await expect(page.getByRole('heading', { level: 1, name: text(locale,'About Until Every Cage is Empty') })).toBeVisible();
    await page.locator('.about-tabs').getByRole('link',{name:text(locale,'FAQ'),exact:true}).click();
    await page.locator('#technology summary').first().click();
    await expect(page.locator('#technology details').first().getByText(text(locale,technology),{exact:true})).toBeVisible();
    await page.locator('#technology details').nth(1).locator('summary').click();
    await expect(page.locator('#technology details').nth(1).getByText(text(locale,tools),{exact:true})).toBeVisible();
    await page.locator('#contributions summary').first().click();
    await expect(page.locator('#contributions details').first().getByText(text(locale,contributions),{exact:true})).toBeVisible();
    await page.goto('./#/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText(text(locale,'See the animal agriculture industry for yourself.'));
    await expect(page.getByRole('heading', { name: text(locale,'What the map covers') })).toBeVisible();
  }
});

test('public Data explanations and unavailable-record actions translate without changing API values',async({page})=>{
  test.setTimeout(90_000);await setup(page);await page.goto('./#/database/downloads');
  for(const locale of locales){
    await page.goto('./#/database/downloads');await select(page,locale.name);
    await expect(page.getByRole('combobox',{name:text(locale,'Country'),exact:true}).locator('option:checked')).toHaveText(text(locale,'All countries'));
    await expect(page.getByRole('combobox',{name:text(locale,'Source'),exact:true}).locator('option:checked')).toHaveText(text(locale,'All sources'));
    await expect(page.getByRole('link',{name:text(locale,'Download CSV'),exact:true})).toHaveAttribute('href',/profile=official/);
    await page.goto('./#/records/550e8400-e29b-41d4-a716-446655440000?release_id=synthetic-public-translation');
    await expect(page.locator('.public-record h1')).toHaveText(text(locale,'Record unavailable'));
    await expect(page.locator('.public-record [role=alert]')).toHaveText(text(locale,'This record is unavailable in the selected public release.'));
    await expect(page.locator('.public-record').getByRole('link')).toHaveText(text(locale,'Browse records'));
  }
});

test('public contribution countries, validation and location fallback translate with zero submissions',async({page})=>{
  test.setTimeout(90_000);await setup(page);let writes=0;page.on('request',request=>{if(request.method()==='POST')writes++;});
  await page.addInitScript(()=>{const original=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(type:string,...args:unknown[]){if(['webgl','webgl2','experimental-webgl'].includes(type))return null;return original.call(this,type,...(args as []));} as typeof HTMLCanvasElement.prototype.getContext;});
  await page.goto('./#/contribute');
  for(const locale of locales){
    await select(page,locale.name);await page.locator('input[name=label]').fill('Synthetic unchanged facility'); await page.locator('select[name=claimed_activity]').selectOption('unclassified');
    const details = page.locator('.optional-details');
    if (await details.getAttribute('open') === null) await details.locator('summary').click();
    const country=page.locator('select[name=country_code]');await country.selectOption('DE');await expect(country.locator('option:checked')).toHaveText(new Intl.DisplayNames([locale.code],{type:'region'}).of('DE')!);await expect(country).toHaveValue('DE');
    await page.locator('input[name=contact_email]').fill('invalid-email');await page.locator('.sharing-permission input').check();await page.locator('.intake button[type=submit]').click();
    await expect(page.locator('.field-error').filter({hasText:text(locale,'Enter a valid email address or leave it blank.')})).toBeVisible();
    await expect(page.locator('input[name=label]')).toHaveValue('Synthetic unchanged facility');
    await expect(page.locator('.coordinate-inputs label').first()).toContainText(text(locale,'Latitude'));
    await expect(page.locator('.clear-point')).toHaveText(text(locale,'Clear selected point'));
    await expect(page.locator('.picker-shell [role=status]')).toHaveText(text(locale,'The map could not be opened. You can enter coordinates below instead.'));
  }
  expect(writes).toBe(0);
});
