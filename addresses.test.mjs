import test from 'node:test';
import assert from 'node:assert/strict';
import {searchText,suggestion} from './order/addresses.mjs';

test('short prefixes search Antwerp and explicit locations are respected',()=>{
 assert.equal(searchText(' M '),'M, Antwerpen');
 assert.equal(searchText('Meir 10'),'Meir 10, Antwerpen');
 for(const q of ['Grote Markt 1, Mechelen','Turnhoutsebaan 1 Deurne','Meir 1, 2000 Antwerpen','2100 Antwerpen']){
  assert.equal(searchText(q),q);
 }
});

test('street suggestions prompt for a number and retain the chosen district',()=>{
 for(const code of ['2100','2140']){
  const street=suggestion('Turnhoutsebaan, Antwerpen ('+code+')');
  assert.equal(street.full,false);
  assert.equal(searchText('Turnhoutsebaan 1',street),'Turnhoutsebaan 1, '+code+' Antwerpen');
  assert.equal(searchText('Meir 1',street),'Meir 1, Antwerpen');
 }
 assert.equal(suggestion('Meir, Antwerpen').full,false);
 const address=suggestion('Grote Markt 12A, 2000 Antwerpen');
 assert.equal(address.full,true);
 assert.equal(searchText(address.label),address.label);
});
