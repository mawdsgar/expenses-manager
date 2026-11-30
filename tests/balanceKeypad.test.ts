import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyBalanceKey } from '../src/utils/balanceKeypad.ts';

test('calculator keys enter a balance in pounds and pennies', () => {
  assert.equal(['4', '5', '8', '9', '.', '3', '8'].reduce(applyBalanceKey, ''), '4589.38');
  assert.equal(['.', '5'].reduce(applyBalanceKey, ''), '0.5');
});
test('calculator limits decimals and integer digits', () => {
  assert.equal(applyBalanceKey('12.34', '5'), '12.34');
  assert.equal(applyBalanceKey('12.3', '.'), '12.3');
  assert.equal(applyBalanceKey('9999999999', '1'), '9999999999');
  assert.equal(applyBalanceKey('0', '7'), '7');
});
test('sign key supports overdrawn balances including starting from zero', () => {
  assert.equal(applyBalanceKey('50', 'sign'), '-50');
  assert.equal(applyBalanceKey('-50', 'sign'), '50');
  assert.equal(['sign', '5', '0'].reduce(applyBalanceKey, ''), '-50');
  assert.equal(['sign', '.', '5'].reduce(applyBalanceKey, ''), '-0.5');
});
test('clear and backspace correct balance entry', () => {
  assert.equal(applyBalanceKey('123.45', 'backspace'), '123.4');
  assert.equal(applyBalanceKey('-1', 'backspace'), '-');
  assert.equal(applyBalanceKey('-', 'backspace'), '');
  assert.equal(applyBalanceKey('123.45', 'clear'), '');
});
