import { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import type { Expense } from '../types/expense';
import { normaliseExpense } from '../types/expense';

const fetchExpenseRecords = async (): Promise<Expense[]> => {
  const { data, error } = await supabase
    .from('expenses')
    .select('*')
    .order('due_date', { ascending: true });

  if (error) throw error;

  // Transform snake_case from DB to camelCase for app
  const transformedExpenses: Expense[] = (data || []).map((item) => normaliseExpense({
    id: item.id,
    payee: item.payee,
    amount: Number(item.amount),
    paidAmount: item.paid_amount == null ? undefined : Number(item.paid_amount),
    dueDate: item.due_date,
    category: item.category,
    paid: Boolean(item.paid),
    account: item.account,
    frequency: item.frequency || 'Monthly',
    intervalCount: item.interval_count == null ? undefined : Number(item.interval_count),
    intervalUnit: item.interval_unit || undefined,
  }));

  return transformedExpenses;
};

export const useExpenses = () => {
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Add new expense
  const addExpense = async (expense: Omit<Expense, 'id'>) => {
    try {
      const { data, error } = await supabase
        .from('expenses')
        .insert([
          {
            payee: expense.payee,
            amount: expense.amount,
            paid_amount: expense.paidAmount,
            due_date: expense.dueDate,
            frequency: expense.frequency,
            interval_count: expense.frequency === 'Custom' ? expense.intervalCount : null,
            interval_unit: expense.frequency === 'Custom' ? expense.intervalUnit : null,
            category: expense.category,
            paid: expense.paid,
            account: expense.account,
          },
        ])
        .select()
        .single();

      if (error) throw error;

      // Add to local state
      const newExpense: Expense = normaliseExpense({
        id: data.id,
        payee: data.payee,
        amount: Number(data.amount),
        paidAmount: data.paid_amount == null ? expense.paidAmount : Number(data.paid_amount),
        dueDate: data.due_date,
        category: data.category,
        paid: Boolean(data.paid),
        account: data.account,
        frequency: data.frequency || 'Monthly',
        intervalCount: data.interval_count == null ? undefined : Number(data.interval_count),
        intervalUnit: data.interval_unit || undefined,
      });

      setExpenses([...expenses, newExpense]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add expense');
      console.error('Error adding expense:', err);
    }
  };

  // Delete expense
  const deleteExpense = async (id: string) => {
    try {
      const { error } = await supabase.from('expenses').delete().eq('id', id);

      if (error) throw error;

      setExpenses(expenses.filter((expense) => expense.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete expense');
      console.error('Error deleting expense:', err);
    }
  };

  // Toggle paid status
  const togglePaid = async (id: string) => {
    try {
      const expense = expenses.find((e) => e.id === id);
      if (!expense) return;

      const { error } = await supabase
        .from('expenses')
        .update({ paid: !expense.paid, paid_amount: expense.paid ? 0 : expense.amount })
        .eq('id', id);

      if (error) throw error;

      setExpenses(
        expenses.map((e) => e.id === id
          ? { ...e, paid: !e.paid, paidAmount: e.paid ? 0 : e.amount }
          : e)
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update expense');
      console.error('Error toggling paid:', err);
    }
  };

  useEffect(() => {
    let active = true;
    const refreshExpenses = () => {
      fetchExpenseRecords()
        .then(records => { if (active) { setExpenses(records); setError(null); } })
        .catch((err: unknown) => {
          if (active) setError(err instanceof Error ? err.message : 'Failed to fetch expenses');
          console.error('Error fetching expenses:', err);
        })
        .finally(() => { if (active) setLoading(false); });
    };
    refreshExpenses();

    // Subscribe to real-time changes
    const channel = supabase
      .channel('expenses-changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'expenses' },
        () => {
          setLoading(true);
          refreshExpenses();
        }
      )
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, []);

  return {
    expenses,
    loading,
    error,
    addExpense,
    deleteExpense,
    togglePaid,
  };
};
