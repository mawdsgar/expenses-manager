import type { Expense, Income } from '../types/expense.ts';
import { getExpenseRemainingAmount } from '../types/expense.ts';
import { getAdjustedPayDate } from './payday.ts';

export const JOINT_OVERDRAFT = 200;

export function calculateSpareMoney({ balance, incomes, expenses, today, payday, bankHolidays, remainingAllowances }: {
  balance: number;
  incomes: Income[];
  expenses: Expense[];
  today: Date;
  payday: Date;
  bankHolidays: ReadonlySet<string>;
  remainingAllowances: number[];
}) {
  const start = new Date(today);
  start.setHours(0, 0, 0, 0);
  const end = new Date(payday);
  end.setHours(0, 0, 0, 0);
  const cents = (amount: number) => Math.round(amount * 100);
  const incoming = incomes.reduce((sum, income) => {
    const due = getAdjustedPayDate(income.dueDate, income.isSalary, bankHolidays);
    // Salary due today or earlier is assumed received and is part of the bank balance.
    // Other income remains outstanding until its due date is advanced by "Mark as paid".
    return due < end && !(income.isSalary && due <= start)
      ? sum + cents(income.amount) : sum;
  }, 0);
  const outgoing = expenses.reduce((sum, expense) =>
    new Date(`${expense.dueDate}T00:00:00`) < end
      ? sum + cents(getExpenseRemainingAmount(expense)) : sum, 0);
  const allowances = remainingAllowances.reduce((sum, amount) => sum + Math.max(0, cents(amount)), 0);
  return {
    incoming: incoming / 100,
    outgoing: outgoing / 100,
    allowances: allowances / 100,
    spare: (cents(balance) + cents(JOINT_OVERDRAFT) + incoming - outgoing - allowances) / 100,
  };
}
