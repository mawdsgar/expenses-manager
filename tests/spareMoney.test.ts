import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateSpareMoney } from '../src/utils/spareMoney.ts';
import type { Expense, Income } from '../src/types/expense.ts';

const income = (dueDate: string, amount: number, isSalary = false): Income => ({
  id: `${dueDate}/${amount}`, from: 'Income', dueDate, amount, isSalary, isPrimary: false, frequency: 'Monthly',
});
const expense = (dueDate: string, amount: number, paidAmount = 0, paid = false): Expense => ({
  id: `${dueDate}/${amount}`, payee: 'Bill', dueDate, amount, paidAmount, paid, account: 'Natwest', category: 'Bills', frequency: 'Monthly',
});
const base = {
  balance: 1000,
  incomes: [],
  expenses: [],
  today: new Date('2026-11-30T00:00:00'),
  payday: new Date('2026-12-23T00:00:00'),
  bankHolidays: new Set<string>(),
  remainingAllowances: [],
};

test('adds overdraft and expected income, subtracts outstanding bills and remaining allowances', () => {
  assert.deepEqual(calculateSpareMoney({
    ...base, incomes: [income('2026-12-01', 1500)],
    expenses: [expense('2026-12-02', 500), expense('2026-12-03', 300, 100), expense('2026-12-04', 250, 250, true)],
    remainingAllowances: [100, 50, 200],
  }), { incoming: 1500, outgoing: 700, allowances: 350, spare: 1650 });
});

test('accepts zero and negative balances and shows shortfalls without clamping', () => {
  assert.equal(calculateSpareMoney({ ...base, balance: -50 }).spare, 150);
  assert.equal(calculateSpareMoney({ ...base, balance: 0 }).spare, 200);
  assert.equal(calculateSpareMoney({ ...base, balance: -250 }).spare, -50);
});

test('includes overdue unpaid income and income due today, but excludes assumed-received salary and next payday income', () => {
  const result = calculateSpareMoney({ ...base, incomes: [
    income('2026-11-29', 500), income('2026-11-30', 38),
    income('2026-11-29', 700, true),
    income('2026-12-23', 6000, true), income('2026-12-24', 1500),
  ] });
  assert.equal(result.incoming, 538);
});

test('counts 1 Dec income as still due when calculating on 2 Dec', () => {
  const result = calculateSpareMoney({
    ...base,
    today: new Date('2026-12-02T00:00:00'),
    payday: new Date('2026-12-24T00:00:00'),
    incomes: [income('2026-12-01', 1250)],
  });
  assert.equal(result.incoming, 1250);
});

test('keeps overdue expenses but excludes expenses due on or after payday', () => {
  const result = calculateSpareMoney({ ...base, expenses: [
    expense('2026-10-01', 100), expense('2026-12-22', 75, 25),
    expense('2026-12-23', 800), expense('2026-12-24', 900),
  ] });
  assert.equal(result.outgoing, 150);
});

test('uses adjusted salary dates and assumes salary due today has already arrived', () => {
  assert.equal(calculateSpareMoney({ ...base, incomes: [income('2026-12-01', 500, true)],
    bankHolidays: new Set(['2026-12-01']),
  }).incoming, 0);
  assert.equal(calculateSpareMoney({ ...base, payday: new Date('2026-12-01T00:00:00'),
    incomes: [income('2026-12-01', 500, true)],
    bankHolidays: new Set(['2026-12-01', '2026-11-30']),
    today: new Date('2026-11-26T00:00:00'),
  }).incoming, 500);
});

test('calculates in pennies and does not offset bills with overpaid allowances', () => {
  assert.equal(calculateSpareMoney({ ...base, balance: 0.1, incomes: [income('2026-12-01', 0.2)],
    expenses: [expense('2026-12-02', 0.3)], remainingAllowances: [-50],
  }).spare, 200);
});
