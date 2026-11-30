import { Fragment, useState, useEffect, useRef, type RefObject } from 'react';
import type { Expense, Income, SavingsAccount } from './types/expense';
import { getExpensePaidAmount, getExpenseRemainingAmount, normaliseExpense } from './types/expense';
import { supabase } from './lib/supabase';
import { useAllowancePayments } from './hooks/useAllowancePayments';
import { allowanceRemaining } from './utils/allowanceRemaining';
import { HouseholdTransfers } from './components/HouseholdTransfers';
import { PersonalAllowance } from './components/PersonalAllowance';
import { AddExpenseModal } from './components/AddExpenseModal';
import { AddIncomeModal } from './components/AddIncomeModal';
import { AddSavingsModal } from './components/AddSavingsModal';
import { RenovationPlanner } from './features/renovation/RenovationPlanner';
import { addMonthsClamped, formatPayDate, getAdjustedPayDate, loadEnglandWalesBankHolidays, toDateKey } from './utils/payday';
import { advanceExpenseDueDate } from './utils/expenseSchedule';
import {
  AlertTriangle,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  CircleDollarSign,
  Download,
  Home,
  Hammer,
  LayoutDashboard,
  PanelLeftClose,
  PanelLeftOpen,
  PiggyBank,
  Pencil,
  Plus,
  ReceiptText,
  RotateCcw,
  Sparkles,
  Star,
  Trash2,
  TrendingDown,
  TrendingUp,
  WalletCards,
  Undo2,
} from 'lucide-react';
import './App.css';

function App() {
  const [activeNavigation, setActiveNavigation] = useState('Overview');
  const [activeWorkspace, setActiveWorkspace] = useState<'overview' | 'renovation'>('overview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() =>
    localStorage.getItem('sidebarCollapsed') === 'true',
  );
  const [expenses, setExpenses] = useState<Expense[]>(() => {
    const saved = localStorage.getItem('expenses');
    if (!saved) return [];
    const parsed = JSON.parse(saved) as Array<Omit<Expense, 'paidAmount'> & { paidAmount?: number }>;
    return parsed.map(normaliseExpense);
  });

  const [incomes, setIncomes] = useState<Income[]>(() => {
    const saved = localStorage.getItem('incomes');
    return saved ? JSON.parse(saved) : [];
  });
  const [bankHolidayDates, setBankHolidayDates] = useState<ReadonlySet<string>>(() => new Set());
  const [bankHolidaysLoaded, setBankHolidaysLoaded] = useState(false);

  const [savings, setSavings] = useState<SavingsAccount[]>(() => {
    const saved = localStorage.getItem('savings');
    return saved ? JSON.parse(saved) : [];
  });

  const [accounts, setAccounts] = useState<string[]>(() => {
    const saved = localStorage.getItem('accounts');
    return saved ? JSON.parse(saved) : ['Natwest', 'Monzo'];
  });

  const [showExpenseModal, setShowExpenseModal] = useState(false);
  const [showIncomeModal, setShowIncomeModal] = useState(false);
  const [showSavingsModal, setShowSavingsModal] = useState(false);
  const [showNewCycleConfirm, setShowNewCycleConfirm] = useState(false);
  const [allowancePaymentsRevision, setAllowancePaymentsRevision] = useState(0);
  const [expensePeriodView, setExpensePeriodView] = useState<'current' | 'all'>('current');
  const [showDeleteExpenseConfirm, setShowDeleteExpenseConfirm] = useState(false);
  const [expenseIdPendingDelete, setExpenseIdPendingDelete] = useState<string | null>(null);
  const [editingSavings, setEditingSavings] = useState<SavingsAccount | undefined>(undefined);
  const [editingIncome, setEditingIncome] = useState<Income | undefined>(undefined);
  const [editingExpense, setEditingExpense] = useState<Expense | undefined>(undefined);
  const [hoveredCategory, setHoveredCategory] = useState<string | null>(null);
  // Table sorting state
  const [sortField, setSortField] = useState<'paid' | 'payee' | 'amount' | 'dueDate' | 'frequency' | 'account' | 'category'>('dueDate');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  // Date range filter state
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const [accountFilter, setAccountFilter] = useState('');
  const expenseListRef = useRef<HTMLDivElement>(null);
  const showCategoryExpenses = (category: string) => {
    setCategoryFilter(category);
    setAccountFilter('');
    setPaymentFilters(['Paid', 'Unpaid', 'Partially Paid']);
    setFromDate('');
    setToDate('');
    setExpensesCollapsed(false);
    requestAnimationFrame(() => expenseListRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };
  const [paymentFilters, setPaymentFilters] = useState<string[]>(['Paid', 'Unpaid', 'Partially Paid']);
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [undoExpenses, setUndoExpenses] = useState<Expense[] | null>(null);
  const [undoTimer, setUndoTimer] = useState<number>(0);
  const [undoIntervalId, setUndoIntervalId] = useState<number | null>(null);

  const [dashboardScrollTarget, setDashboardScrollTarget] = useState<HTMLElement | null>(null);

  // Dashboard roll-up (collapsing one collapses all)
  const [dashboardCollapsed, setDashboardCollapsed] = useState(() => {
    const saved = localStorage.getItem('dashboardCollapsed');
    if (saved === null) return false;
    return saved === 'true';
  });

  useEffect(() => {
    localStorage.setItem('dashboardCollapsed', String(dashboardCollapsed));
  }, [dashboardCollapsed]);

  useEffect(() => {
    localStorage.setItem('sidebarCollapsed', String(sidebarCollapsed));
  }, [sidebarCollapsed]);

  const toggleDashboardCollapsed = (sectionRef?: RefObject<HTMLElement | null>) => {
    if (dashboardCollapsed) {
      setAllowancesExpanded(true);
      setExpensesBreakdownExpanded(true);
    }
    if (dashboardCollapsed && sectionRef?.current) {
      setDashboardScrollTarget(sectionRef.current);
    }
    setDashboardCollapsed((prev) => !prev);
  };

  const toggleExpensesCollapsed = () => {
    setExpensesCollapsed((prev) => !prev);
  };

  // Allowances state (saved to localStorage)
  const [allowance1, setAllowance1] = useState(() => {
    const saved = localStorage.getItem('allowance1');
    return saved || '';
  });
  const [allowance2, setAllowance2] = useState(() => {
    const saved = localStorage.getItem('allowance2');
    return saved || '';
  });
  const [allowanceName1, setAllowanceName1] = useState(() => localStorage.getItem('allowanceName1') || 'Personal Allowance 1');
  const [allowanceName2, setAllowanceName2] = useState(() => localStorage.getItem('allowanceName2') || 'Personal Allowance 2');
  const [foodKidsFuel, setFoodKidsFuel] = useState(() => {
    const saved = localStorage.getItem('foodKidsFuel');
    return saved || '';
  });
  const [allowancesLastSaved, setAllowancesLastSaved] = useState(() => ({
    allowance1: localStorage.getItem('allowance1') || '',
    allowance2: localStorage.getItem('allowance2') || '',
    foodKidsFuel: localStorage.getItem('foodKidsFuel') || '',
    allowanceName1: localStorage.getItem('allowanceName1') || 'Personal Allowance 1',
    allowanceName2: localStorage.getItem('allowanceName2') || 'Personal Allowance 2',
  }));
  const [isSavingAllowances, setIsSavingAllowances] = useState(false);
  const [allowancesSaveError, setAllowancesSaveError] = useState<string | null>(null);
  const [allowancesLoaded, setAllowancesLoaded] = useState(false);
  const [allowancesRowId, setAllowancesRowId] = useState<string | null>(null);

  // Expandable sections state
  const [allowancesExpanded, setAllowancesExpanded] = useState(false);
  const [expensesBreakdownExpanded, setExpensesBreakdownExpanded] = useState(false);
  const [expensesCollapsed, setExpensesCollapsed] = useState(() => {
    const saved = localStorage.getItem('expensesCollapsed');
    if (saved !== null) return saved === 'true';
    if (typeof window !== 'undefined') {
      return !window.matchMedia('(min-width: 768px)').matches;
    }
    return false;
  });

  useEffect(() => {
    localStorage.setItem('expenses', JSON.stringify(expenses));
  }, [expenses]);

  useEffect(() => {
    localStorage.setItem('incomes', JSON.stringify(incomes));
  }, [incomes]);

  useEffect(() => {
    loadEnglandWalesBankHolidays().then((dates) => {
      setBankHolidayDates(dates);
      setBankHolidaysLoaded(true);
    });
  }, []);

  useEffect(() => {
    localStorage.setItem('expensesCollapsed', String(expensesCollapsed));
  }, [expensesCollapsed]);

  // Supabase: detect if configured
  const supabaseEnabled = Boolean(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY);

  // On mount: if Supabase enabled, load incomes, expenses, and savings from DB
  useEffect(() => {
    const loadIncomes = async () => {
      if (!supabaseEnabled) return;
      const { data, error } = await supabase
        .from('incomes')
        .select('*')
        .order('due_date', { ascending: true });
      if (error) {
        console.error('Failed to load incomes from Supabase:', error.message);
        return;
      }
      const mapped = (data || []).map((row): Income => ({
        id: row.id,
        amount: Number(row.amount),
        frequency: row.frequency,
        from: row.from,
        dueDate: row.due_date,
        isPrimary: row.is_primary,
        isSalary: Boolean(row.is_salary),
      }));
      setIncomes(mapped);
    };

    const loadExpenses = async () => {
      if (!supabaseEnabled) return;
      const { data, error } = await supabase
        .from('expenses')
        .select('*')
        .order('due_date', { ascending: true });
      if (error) {
        console.error('Failed to load expenses from Supabase:', error.message);
        return;
      }
      const mapped = (data || []).map((row): Expense => normaliseExpense({
        id: row.id,
        payee: row.payee,
        amount: Number(row.amount),
        paidAmount: row.paid_amount == null ? undefined : Number(row.paid_amount),
        payments: row.payments ?? [],
        dueDate: row.due_date,
        frequency: row.frequency,
        intervalCount: row.interval_count == null ? undefined : Number(row.interval_count),
        intervalUnit: row.interval_unit || undefined,
        category: row.category,
        paid: Boolean(row.paid),
        account: row.account,
      }));
      setExpenses(mapped);
    };

    const loadSavings = async () => {
      if (!supabaseEnabled) return;
      const { data, error } = await supabase
        .from('savings')
        .select('*')
        .order('created_at', { ascending: true });
      if (error) {
        console.error('Failed to load savings from Supabase:', error.message);
        return;
      }
      const mapped = (data || []).map((row): SavingsAccount => ({
        id: row.id,
        name: row.name,
        balance: Number(row.balance),
        accountType: row.account_type,
        interestRate: row.interest_rate === null ? null : Number(row.interest_rate),
        isVariableRate: Boolean(row.is_variable_rate),
      }));
      setSavings(mapped);
    };

    const loadAllowances = async () => {
      if (!supabaseEnabled) {
        setAllowancesLoaded(true);
        return;
      }
      const { data, error } = await supabase
        .from('allowances')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(1);
      if (error) {
        console.error('Failed to load allowances from Supabase:', error.message);
        setAllowancesLoaded(true);
        return;
      }
      if (data && data.length > 0) {
        const row = data[0];
        setAllowancesRowId(row.id ?? null);
        setAllowanceName1(row.allowance_name_1 || 'Personal Allowance 1');
        setAllowanceName2(row.allowance_name_2 || 'Personal Allowance 2');
        setAllowance1(row.allowance1 != null ? String(row.allowance1) : '');
        setAllowance2(row.allowance2 != null ? String(row.allowance2) : '');
        setFoodKidsFuel(row.food_kids_fuel != null ? String(row.food_kids_fuel) : '');
        setAllowancesLastSaved({
          allowance1: row.allowance1 != null ? String(row.allowance1) : '',
          allowance2: row.allowance2 != null ? String(row.allowance2) : '',
          foodKidsFuel: row.food_kids_fuel != null ? String(row.food_kids_fuel) : '',
          allowanceName1: row.allowance_name_1 || 'Personal Allowance 1',
          allowanceName2: row.allowance_name_2 || 'Personal Allowance 2',
        });
      }
      setAllowancesLoaded(true);
    };

    loadIncomes();
    loadExpenses();
    loadSavings();
    loadAllowances();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    localStorage.setItem('savings', JSON.stringify(savings));
  }, [savings]);

  useEffect(() => {
    if (!dashboardCollapsed && dashboardScrollTarget) {
      const target = dashboardScrollTarget;
      requestAnimationFrame(() => {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        setDashboardScrollTarget(null);
      });
    }
  }, [dashboardCollapsed, dashboardScrollTarget]);

  useEffect(() => {
    localStorage.setItem('accounts', JSON.stringify(accounts));
  }, [accounts]);

  const allowancesDirty = allowancesLoaded && (
    allowance1 !== allowancesLastSaved.allowance1 ||
    allowance2 !== allowancesLastSaved.allowance2 ||
    allowanceName1 !== allowancesLastSaved.allowanceName1 ||
    allowanceName2 !== allowancesLastSaved.allowanceName2 ||
    foodKidsFuel !== allowancesLastSaved.foodKidsFuel
  );

  const saveAllowances = async () => {
    if (!allowancesLoaded) return;

    const savedName1 = allowanceName1.trim() || 'Personal Allowance 1';
    const savedName2 = allowanceName2.trim() || 'Personal Allowance 2';
    setIsSavingAllowances(true);
    setAllowancesSaveError(null);

    const payload = {
      allowance1: Number(allowance1) || 0,
      allowance2: Number(allowance2) || 0,
      food_kids_fuel: Number(foodKidsFuel) || 0,
      allowance_name_1: savedName1,
      allowance_name_2: savedName2,
    };

    try {
      if (supabaseEnabled) {
        if (allowancesRowId) {
          const { error } = await supabase
            .from('allowances')
            .update(payload)
            .eq('id', allowancesRowId);
          if (error) throw error;
        } else {
          const { data, error } = await supabase
            .from('allowances')
            .insert(payload)
            .select('id')
            .single();
          if (error) throw error;
          setAllowancesRowId(data?.id ?? null);
        }
      }

      // Always mirror to localStorage as a convenient fallback.
      localStorage.setItem('allowance1', allowance1);
      localStorage.setItem('allowance2', allowance2);
      localStorage.setItem('foodKidsFuel', foodKidsFuel);
      localStorage.setItem('allowanceName1', savedName1);
      localStorage.setItem('allowanceName2', savedName2);
      setAllowanceName1(savedName1);
      setAllowanceName2(savedName2);
      setAllowancesLastSaved({ allowance1, allowance2, foodKidsFuel, allowanceName1: savedName1, allowanceName2: savedName2 });
    } catch (error: unknown) {
      console.error('Failed to save allowances:', error);
      const message = error && typeof error === 'object' && 'message' in error
        ? String(error.message)
        : 'Failed to save allowances';
      setAllowancesSaveError(message);
    } finally {
      setIsSavingAllowances(false);
    }
  };

  const [savingAllowanceName, setSavingAllowanceName] = useState<number | null>(null);
  const [allowanceNameErrors, setAllowanceNameErrors] = useState<Record<number, string>>({});
  const saveAllowanceName = async (person: number) => {
    if (!allowancesLoaded || savingAllowanceName !== null || savingAllowanceAmount !== null || isSavingAllowances) return;
    if (!allowancesRowId && supabaseEnabled) {
      await saveAllowances();
      return;
    }
    const name = (person === 1 ? allowanceName1 : allowanceName2).trim() || `Personal Allowance ${person}`;
    setSavingAllowanceName(person);
    setAllowanceNameErrors(previous => ({ ...previous, [person]: '' }));
    try {
      if (supabaseEnabled) {
        const { error } = await supabase.from('allowances')
          .update({ [person === 1 ? 'allowance_name_1' : 'allowance_name_2']: name })
          .eq('id', allowancesRowId).select('id').single();
        if (error) throw error;
      }
      localStorage.setItem(`allowanceName${person}`, name);
      (person === 1 ? setAllowanceName1 : setAllowanceName2)(name);
      setAllowancesLastSaved(previous => ({ ...previous, [person === 1 ? 'allowanceName1' : 'allowanceName2']: name }));
    } catch {
      setAllowanceNameErrors(previous => ({ ...previous, [person]: 'Name could not be saved. Please try again.' }));
    } finally {
      setSavingAllowanceName(null);
    }
  };

  const [savingAllowanceAmount, setSavingAllowanceAmount] = useState<number | null>(null);
  const [allowanceAmountErrors, setAllowanceAmountErrors] = useState<Record<number, string>>({});
  const saveAllowanceAmount = async (person: number) => {
    if (!allowancesLoaded || savingAllowanceAmount !== null || savingAllowanceName !== null || isSavingAllowances) return;
    const value = person === 1 ? allowance1 : allowance2;
    const amount = Number(value);
    if (value.trim() === '' || !Number.isFinite(amount) || amount < 0 || amount > 9999999999.99) return;
    if (!allowancesRowId && supabaseEnabled) { await saveAllowances(); return; }
    const savedAmount = String(Math.round(amount * 100) / 100);
    setSavingAllowanceAmount(person);
    setAllowanceAmountErrors(previous => ({ ...previous, [person]: '' }));
    try {
      if (supabaseEnabled) {
        const { error } = await supabase.from('allowances').update({ [person === 1 ? 'allowance1' : 'allowance2']: Number(savedAmount) })
          .eq('id', allowancesRowId).select('id').single();
        if (error) throw error;
      }
      localStorage.setItem(`allowance${person}`, savedAmount);
      (person === 1 ? setAllowance1 : setAllowance2)(savedAmount);
      setAllowancesLastSaved(previous => ({ ...previous, [person === 1 ? 'allowance1' : 'allowance2']: savedAmount }));
    } catch {
      setAllowanceAmountErrors(previous => ({ ...previous, [person]: 'Amount could not be saved. Please try again.' }));
    } finally { setSavingAllowanceAmount(null); }
  };

  // Auto-update income due dates when they're reached
  useEffect(() => {
    if (!bankHolidaysLoaded) return;
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    let cancelled = false;
    const advanceIncomes = async () => {
      const updatedIncomes = await Promise.all(incomes.map(async income => {
        const scheduledDueDate = new Date(`${income.dueDate}T00:00:00`);
        const payDate = getAdjustedPayDate(income.dueDate, income.isSalary, bankHolidayDates);
        scheduledDueDate.setHours(0, 0, 0, 0);

        const recurringSalary = income.isSalary && income.frequency !== 'One-time';
        const shouldAdvance = income.frequency === 'Monthly' || recurringSalary;
        if (payDate.getTime() === today.getTime() && shouldAdvance) {
          let newDueDate: Date;
          if (income.frequency === 'Weekly') {
            newDueDate = new Date(scheduledDueDate);
            newDueDate.setDate(newDueDate.getDate() + 7);
          } else {
            newDueDate = addMonthsClamped(scheduledDueDate, income.frequency === 'Yearly' ? 12 : 1);
          }
        
          const next = {
            ...income,
            dueDate: toDateKey(newDueDate)
          };
          // Also persist to Supabase if enabled
          if (supabaseEnabled) {
            await supabase
              .from('incomes')
              .update({ due_date: next.dueDate })
              .eq('id', income.id)
              .then(({ error }) => {
                if (error) console.error('Failed to bump income due date in Supabase:', error.message);
              });
          }
          return next;
        }
      
        return income;
      }));

      if (!cancelled && JSON.stringify(updatedIncomes) !== JSON.stringify(incomes)) {
        setIncomes(updatedIncomes);
      }
    };
    void advanceIncomes();
    return () => { cancelled = true; };
  }, [incomes, bankHolidayDates, bankHolidaysLoaded, supabaseEnabled]);

  const addExpense = (expense: Omit<Expense, 'id'>) => {
    const insert = async () => {
      if (supabaseEnabled) {
        const { data, error } = await supabase
          .from('expenses')
          .insert({
            payee: expense.payee,
            amount: expense.amount,
            paid_amount: expense.paidAmount,
            payments: expense.payments ?? [],
            due_date: expense.dueDate,
            frequency: expense.frequency,
            interval_count: expense.frequency === 'Custom' ? expense.intervalCount : null,
            interval_unit: expense.frequency === 'Custom' ? expense.intervalUnit : null,
            category: expense.category,
            paid: expense.paid,
            account: expense.account,
          })
          .select()
          .single();
        if (error) {
          throw error;
        }
        const newExpense: Expense = normaliseExpense({
          id: data.id,
          payee: data.payee,
          amount: Number(data.amount),
          paidAmount: data.paid_amount == null ? expense.paidAmount : Number(data.paid_amount),
          payments: data.payments ?? [],
          dueDate: data.due_date,
          frequency: data.frequency,
          intervalCount: data.interval_count == null ? expense.intervalCount : Number(data.interval_count),
          intervalUnit: data.interval_unit || expense.intervalUnit,
          category: data.category,
          paid: Boolean(data.paid),
          account: data.account,
        });
        setExpenses([...expenses, newExpense]);
      } else {
        const newExpense: Expense = normaliseExpense({ ...expense, id: crypto.randomUUID() });
        setExpenses([...expenses, newExpense]);
      }
    };
    return insert();
  };

  const editExpense = (expense: Expense) => {
    const updatedExpense = normaliseExpense(expense);
    const updateLocal = () => setExpenses((current) => current.map((e) => e.id === expense.id ? updatedExpense : e));
    const updateRemote = async () => {
      if (!supabaseEnabled) return updateLocal();
      const { error } = await supabase
        .from('expenses')
        .update({
          payee: expense.payee,
          amount: updatedExpense.amount,
          paid_amount: updatedExpense.paidAmount,
          payments: updatedExpense.payments ?? [],
          due_date: updatedExpense.dueDate,
          frequency: updatedExpense.frequency,
          interval_count: updatedExpense.frequency === 'Custom' ? updatedExpense.intervalCount : null,
          interval_unit: updatedExpense.frequency === 'Custom' ? updatedExpense.intervalUnit : null,
          category: updatedExpense.category,
          paid: updatedExpense.paid,
          account: updatedExpense.account,
        })
        .eq('id', expense.id);
      if (error) throw error;
      updateLocal();
    };
    return updateRemote();
  };

  const requestDeleteExpense = (id: string) => {
    setExpenseIdPendingDelete(id);
    setShowDeleteExpenseConfirm(true);
  };

  const confirmDeleteExpense = async () => {
    const id = expenseIdPendingDelete;
    if (!id) return;

    setShowDeleteExpenseConfirm(false);
    setExpenseIdPendingDelete(null);

    if (supabaseEnabled) {
      const { error } = await supabase.from('expenses').delete().eq('id', id);
      if (error) console.error('Failed to delete expense in Supabase:', error.message);
    }
    setExpenses((prev) => prev.filter((e) => e.id !== id));
  };

  const openEditExpense = (expense: Expense) => {
    setEditingExpense(expense);
    setShowExpenseModal(true);
  };

  const closeExpenseModal = () => {
    setShowExpenseModal(false);
    setEditingExpense(undefined);
  };

  const addAccount = (accountName: string) => {
    if (!accounts.includes(accountName)) {
      setAccounts([...accounts, accountName]);
    }
  };

  const addIncome = (income: Omit<Income, 'id'>) => {
    const insert = async () => {
      if (supabaseEnabled) {
        const { data, error } = await supabase
          .from('incomes')
          .insert({
            amount: income.amount,
            frequency: income.frequency,
            from: income.from,
            due_date: income.dueDate,
            is_primary: income.isPrimary,
            is_salary: income.isSalary,
          })
          .select()
          .single();
        if (error) {
          console.error('Failed to add income to Supabase:', error.message);
          return;
        }
        const newIncome: Income = {
          id: data.id,
          amount: Number(data.amount),
          frequency: data.frequency,
          from: data.from,
          dueDate: data.due_date,
          isPrimary: data.is_primary,
          isSalary: Boolean(data.is_salary),
        };
        setIncomes([...incomes, newIncome]);
      } else {
        const newIncome: Income = { ...income, id: crypto.randomUUID() };
        setIncomes([...incomes, newIncome]);
      }
    };
    insert();
  };

  const editIncome = (income: Income) => {
    const updateLocal = () => setIncomes(incomes.map((i) => i.id === income.id ? income : i));
    const updateRemote = async () => {
      if (!supabaseEnabled) return updateLocal();
      const { error } = await supabase
        .from('incomes')
        .update({
          amount: income.amount,
          frequency: income.frequency,
          from: income.from,
          due_date: income.dueDate,
          is_primary: income.isPrimary,
          is_salary: income.isSalary,
        })
        .eq('id', income.id);
      if (error) console.error('Failed to update income in Supabase:', error.message);
      updateLocal();
    };
    updateRemote();
  };

  const deleteIncome = (id: string) => {
    if (confirm('Are you sure you want to delete this income source?')) {
      const perform = async () => {
        if (supabaseEnabled) {
          const { error } = await supabase.from('incomes').delete().eq('id', id);
          if (error) console.error('Failed to delete income in Supabase:', error.message);
        }
        setIncomes(incomes.filter((i) => i.id !== id));
      };
      perform();
    }
  };

  const openEditIncome = (income: Income) => {
    setEditingIncome(income);
    setShowIncomeModal(true);
  };

  const closeIncomeModal = () => {
    setShowIncomeModal(false);
    setEditingIncome(undefined);
  };

  const addSavingsAccount = (account: Omit<SavingsAccount, 'id'>) => {
    const insert = async () => {
      if (supabaseEnabled) {
        const { data, error } = await supabase
          .from('savings')
          .insert({
            name: account.name,
            balance: account.balance,
            account_type: account.accountType,
            interest_rate: account.interestRate,
            is_variable_rate: account.isVariableRate,
          })
          .select()
          .single();
        if (error) {
          console.error('Failed to add savings account to Supabase:', error.message);
          return;
        }
        const newAccount: SavingsAccount = {
          id: data.id,
          name: data.name,
          balance: Number(data.balance),
          accountType: data.account_type,
          interestRate: data.interest_rate === null ? null : Number(data.interest_rate),
          isVariableRate: Boolean(data.is_variable_rate),
        };
        setSavings([...savings, newAccount]);
      } else {
        const newAccount: SavingsAccount = {
          ...account,
          id: crypto.randomUUID(),
        };
        setSavings([...savings, newAccount]);
      }
    };
    insert();
  };

  const editSavingsAccount = (account: SavingsAccount) => {
    const updateLocal = () => setSavings(savings.map((s) => s.id === account.id ? account : s));
    const updateRemote = async () => {
      if (!supabaseEnabled) return updateLocal();
      const { error } = await supabase
        .from('savings')
        .update({
          name: account.name,
          balance: account.balance,
          account_type: account.accountType,
          interest_rate: account.interestRate,
          is_variable_rate: account.isVariableRate,
        })
        .eq('id', account.id);
      if (error) console.error('Failed to update savings account in Supabase:', error.message);
      updateLocal();
    };
    updateRemote();
  };

  const deleteSavingsAccount = (id: string) => {
    if (confirm('Are you sure you want to delete this savings account?')) {
      const perform = async () => {
        if (supabaseEnabled) {
          const { error } = await supabase.from('savings').delete().eq('id', id);
          if (error) console.error('Failed to delete savings account in Supabase:', error.message);
        }
        setSavings(savings.filter((s) => s.id !== id));
      };
      perform();
    }
  };

  const openEditSavings = (account: SavingsAccount) => {
    setEditingSavings(account);
    setShowSavingsModal(true);
  };

  const closeSavingsModal = () => {
    setShowSavingsModal(false);
    setEditingSavings(undefined);
  };

  const togglePaid = async (id: string) => {
    const expense = expenses.find(e => e.id === id);
    if (!expense) return;
    
    const updated = expenses.map((e) =>
      e.id === id
        ? { ...e, paid: !e.paid, paidAmount: e.paid ? 0 : e.amount, payments: e.paid ? [] : e.payments }
        : e
    );
    setExpenses(updated);

    if (supabaseEnabled) {
      const { error } = await supabase
        .from('expenses')
        .update({ paid: !expense.paid, paid_amount: expense.paid ? 0 : expense.amount, payments: expense.paid ? [] : expense.payments ?? [] })
        .eq('id', id);
      if (error) console.error('Failed to toggle paid in Supabase:', error.message);
    }
  };

  const exportToExcel = async () => {
    const XLSX = await import('xlsx');
    // Prepare data for Excel export
    const exportData = expenses.map(expense => ({
      Payee: expense.payee,
      'Total Amount': expense.amount,
      'Paid Amount': getExpensePaidAmount(expense),
      Remaining: getExpenseRemainingAmount(expense),
      'Due Date': new Date(expense.dueDate).toLocaleDateString('en-GB'),
      Frequency: expense.frequency,
      Account: expense.account,
      Category: expense.category,
      Paid: expense.paid ? 'Yes' : 'No'
    }));

    // Create worksheet
    const ws = XLSX.utils.json_to_sheet(exportData);
    
    // Create workbook
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Expenses');
    
    // Generate filename with current date
    const fileName = `expenses_${new Date().toISOString().split('T')[0]}.xlsx`;
    
    // Download file
    XLSX.writeFile(wb, fileName);
  };

  const markAllUnpaid = async () => {
    const updated = expenses.map(expense => ({ ...expense, paid: false, paidAmount: 0, payments: [] }));
    setExpenses(updated);
    if (supabaseEnabled) {
      const { error } = await supabase
        .from('expenses')
        .update({ paid: false, paid_amount: 0, payments: [] })
        .in('id', expenses.map(e => e.id));
      if (error) console.error('Failed to mark all unpaid in Supabase:', error.message);
    }
  };

  const markAllPaid = async () => {
    const updated = expenses.map(expense => ({ ...expense, paid: true, paidAmount: expense.amount }));
    setExpenses(updated);
    if (supabaseEnabled) {
      const { error } = await supabase
        .from('expenses')
        .update({ paid: true })
        .in('id', expenses.map(e => e.id));
      for (const expense of expenses) {
        const { error: paidAmountError } = await supabase
          .from('expenses')
          .update({ paid_amount: expense.amount })
          .eq('id', expense.id);
        if (paidAmountError) console.error('Failed to mark all expenses paid in Supabase:', paidAmountError.message);
      }
      if (error) console.error('Failed to mark all paid in Supabase:', error.message);
    }
  };

  const undoNewCycle = async () => {
    if (undoExpenses) {
      setExpenses(undoExpenses);
      
      // Restore to Supabase if enabled
      if (supabaseEnabled) {
        const { error } = await supabase.from('expenses').upsert(
          undoExpenses.map(expense => ({
            id: expense.id,
            payee: expense.payee,
            amount: expense.amount,
            paid_amount: expense.paidAmount,
            payments: expense.payments ?? [],
            due_date: expense.dueDate,
            frequency: expense.frequency,
            interval_count: expense.frequency === 'Custom' ? expense.intervalCount : null,
            interval_unit: expense.frequency === 'Custom' ? expense.intervalUnit : null,
            category: expense.category,
            paid: expense.paid,
            account: expense.account,
          })),
          { onConflict: 'id' },
        );
        if (error) console.error('Failed to undo expense cycle in Supabase:', error.message);
      }

      setUndoExpenses(null);
      setUndoTimer(0);
      if (undoIntervalId) {
        clearInterval(undoIntervalId);
        setUndoIntervalId(null);
      }
    }
  };

  const newCycle = () => {
    setShowNewCycleConfirm(true);
  };

  const confirmNewCycle = async () => {
    setShowNewCycleConfirm(false);

    // Store current state for undo
    setUndoExpenses([...expenses]);

    // A completed one-time expense has no next occurrence, so remove it from the plan.
    const completedOneTimeExpenses = expenses.filter(expense => expense.frequency === 'One-time' && expense.paid);
    const updatedExpenses = expenses
      .filter(expense => !(expense.frequency === 'One-time' && expense.paid))
      .map(expense => {
      return {
        ...expense,
        paid: false,
        paidAmount: 0,
        payments: [],
        dueDate: advanceExpenseDueDate(expense),
      };
    });

    setExpenses(updatedExpenses);

    // Persist to Supabase if enabled
    if (supabaseEnabled) {
      if (completedOneTimeExpenses.length > 0) {
        const { error } = await supabase
          .from('expenses')
          .delete()
          .in('id', completedOneTimeExpenses.map(expense => expense.id));
        if (error) console.error('Failed to remove completed one-time expenses:', error.message);
      }
      for (const expense of updatedExpenses) {
        const { error } = await supabase
          .from('expenses')
          .update({
            paid: false,
            paid_amount: 0,
            payments: [],
            due_date: expense.dueDate,
          })
          .eq('id', expense.id);
        if (error) console.error('Failed to update expense in new cycle:', error.message);
      }
    }

    // Start 10-second countdown
    setUndoTimer(10);
    const intervalId = window.setInterval(() => {
      setUndoTimer(prev => {
        if (prev <= 1) {
          clearInterval(intervalId);
          setUndoExpenses(null);
          setUndoIntervalId(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    setUndoIntervalId(intervalId);
  };

  // Calculate totals
  const totalIncomeFromSources = incomes.reduce((sum, income) => {
    if (income.frequency === 'Monthly') return sum + income.amount;
    if (income.frequency === 'Weekly') return sum + (income.amount * 4.33);
    if (income.frequency === 'Yearly') return sum + (income.amount / 12);
    return sum;
  }, 0);

  const totalIncome = totalIncomeFromSources;
  const primaryIncome = incomes.find(income => income.isPrimary);

  const totalSavings = savings.reduce((sum, account) => sum + account.balance, 0);

  // Calculate allowances total
  const totalAllowances = 
    (parseFloat(allowance1) || 0) + 
    (parseFloat(allowance2) || 0) + 
    (parseFloat(foodKidsFuel) || 0);

  // Calculate days until next payday (from primary income)
  const weeklyAllowanceSchedule = (() => {
    if (!primaryIncome || primaryIncome.frequency !== 'Monthly') return [];

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    let scheduledNextPayday = new Date(`${primaryIncome.dueDate}T00:00:00`);
    while (getAdjustedPayDate(toDateKey(scheduledNextPayday), primaryIncome.isSalary, bankHolidayDates) < today) {
      scheduledNextPayday = addMonthsClamped(scheduledNextPayday, 1);
    }
    const nextPayday = getAdjustedPayDate(toDateKey(scheduledNextPayday), primaryIncome.isSalary, bankHolidayDates);
    const cycleStart = getAdjustedPayDate(toDateKey(addMonthsClamped(scheduledNextPayday, -1)), primaryIncome.isSalary, bankHolidayDates);
    const cycleDays = Math.round((nextPayday.getTime() - cycleStart.getTime()) / 86400000);
    const allowance = Number(foodKidsFuel) || 0;
    const weeks: Array<{ week: number; start: Date; end: Date; amount: number }> = [];

    for (let offset = 0, week = 1; offset < cycleDays; offset += 7, week += 1) {
      const days = Math.min(7, cycleDays - offset);
      const start = new Date(cycleStart);
      start.setDate(start.getDate() + offset);
      const end = new Date(start);
      end.setDate(end.getDate() + days - 1);
      const amount = week === Math.ceil(cycleDays / 7)
        ? allowance - weeks.reduce((sum, item) => sum + item.amount, 0)
        : Math.round((allowance * days / cycleDays) * 100) / 100;
      weeks.push({ week, start, end, amount });
    }
    return weeks;
  })();
  const payPeriod = (() => {
    if (!primaryIncome || primaryIncome.frequency !== 'Monthly') return null;
    const todayDate = new Date();
    todayDate.setHours(0, 0, 0, 0);
    let nextScheduled = new Date(`${primaryIncome.dueDate}T00:00:00`);
    while (getAdjustedPayDate(toDateKey(nextScheduled), primaryIncome.isSalary, bankHolidayDates) < todayDate) {
      nextScheduled = addMonthsClamped(nextScheduled, 1);
    }
    const end = getAdjustedPayDate(toDateKey(nextScheduled), primaryIncome.isSalary, bankHolidayDates);
    const start = getAdjustedPayDate(toDateKey(addMonthsClamped(nextScheduled, -1)), primaryIncome.isSalary, bankHolidayDates);
    start.setHours(0, 0, 0, 0);
    end.setHours(0, 0, 0, 0);
    return { start, end };
  })();
  const displayedPayPeriod = expensePeriodView === 'all' ? null : payPeriod;
  const expensesInPayPeriod = displayedPayPeriod
    ? expenses.filter(expense => {
        const due = new Date(`${expense.dueDate}T00:00:00`);
        return due >= displayedPayPeriod.start && due < displayedPayPeriod.end;
      })
    : expenses;
  const totalExpenses = expensesInPayPeriod.reduce((sum, expense) => sum + expense.amount, 0);
  const totalExpenditure = totalExpenses + totalAllowances;
  const remainingIncome = totalIncome - totalExpenditure;
  const primaryPayDate = payPeriod?.end ?? (primaryIncome
    ? getAdjustedPayDate(primaryIncome.dueDate, primaryIncome.isSalary, bankHolidayDates)
    : null);
  const daysUntilPayday = primaryPayDate
    ? Math.ceil((primaryPayDate.getTime() - new Date().getTime()) / (1000 * 60 * 60 * 24))
    : null;

  // Calculate left to go out: sum of unpaid expenses due between now and next payday
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const nextPaydayDate = primaryPayDate;
  nextPaydayDate?.setHours(0, 0, 0, 0);
  
  const unpaidExpensesDueBeforePayday = expenses
    .filter(expense => {
      if (!nextPaydayDate) return false;
      if (getExpenseRemainingAmount(expense) <= 0) return false;
      
      const expenseDueDate = new Date(expense.dueDate);
      expenseDueDate.setHours(0, 0, 0, 0);
      // Payday starts the next cashflow cycle, so only count expenses before it.
      return expenseDueDate < nextPaydayDate;
    })
    .reduce((sum, expense) => sum + getExpenseRemainingAmount(expense), 0);

  const allowancePayments = useAllowancePayments(payPeriod ? toDateKey(payPeriod.start) : '', payPeriod ? toDateKey(payPeriod.end) : '', supabaseEnabled, allowancePaymentsRevision);
  const remainingPersonal1 = payPeriod ? allowanceRemaining(Number(allowancesLastSaved.allowance1) || 0, allowancePayments.personal1) : 0;
  const remainingPersonal2 = payPeriod ? allowanceRemaining(Number(allowancesLastSaved.allowance2) || 0, allowancePayments.personal2) : 0;
  const remainingHousehold = payPeriod ? allowanceRemaining(Number(allowancesLastSaved.foodKidsFuel) || 0, allowancePayments.household) : 0;
  const leftToGoOut = unpaidExpensesDueBeforePayday + remainingPersonal1 + remainingPersonal2 + remainingHousehold;
  const cashflowLoading = !allowancesLoaded || allowancePayments.loading;

  // Calculate expenses breakdown by account
  const expensesByAccount = expensesInPayPeriod.reduce((acc, expense) => {
    acc[expense.account] = (acc[expense.account] || 0) + expense.amount;
    return acc;
  }, {} as Record<string, number>);

  // Calculate expenses breakdown by category
  const expensesByCategory = expensesInPayPeriod.reduce((acc, expense) => {
    acc[expense.category] = (acc[expense.category] || 0) + expense.amount;
    return acc;
  }, {} as Record<string, number>);

  // Sort categories by spending amount (highest first)
  const sortedCategories = Object.entries(expensesByCategory)
    .sort(([, a], [, b]) => b - a);

  const categoryColors = ['#149b73', '#ef5b55', '#2f80ed', '#f5b52a', '#8055d6', '#159ab1'];
  let categorySegmentOffset = 0;
  const categorySegments = sortedCategories.map(([category, amount], index) => {
    const percentage = (amount / totalExpenses) * 100;
    const segment = {
      category,
      amount,
      percentage,
      color: category === 'Household Subs' ? '#e87924' : categoryColors[index % categoryColors.length],
      offset: categorySegmentOffset,
      length: Math.max(percentage - 1.2, 0.6),
    };
    categorySegmentOffset += percentage;
    return segment;
  });
  const categoryBadgeColors = new Map(categorySegments.map(({ category, color }) => [category, color]));
  categoryBadgeColors.set('Household Subs', '#e87924');
  const hoveredCategoryDetails = categorySegments.find((segment) => segment.category === hoveredCategory);

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('en-GB', {
      style: 'currency',
      currency: 'GBP',
    }).format(amount);
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  };

  // Sorting helpers
  const compareValues = (a: Expense, b: Expense, field: typeof sortField) => {
    let av: string | number;
    let bv: string | number;
    switch (field) {
      case 'amount':
        av = a.amount; bv = b.amount; break;
      case 'dueDate':
        av = new Date(a.dueDate).getTime();
        bv = new Date(b.dueDate).getTime();
        break;
      case 'paid':
        av = a.paid ? 1 : 0; bv = b.paid ? 1 : 0; break;
      case 'payee':
        av = a.payee.toLowerCase(); bv = b.payee.toLowerCase(); break;
      case 'frequency':
        av = a.frequency; bv = b.frequency; break;
      case 'account':
        av = a.account.toLowerCase(); bv = b.account.toLowerCase(); break;
      case 'category':
        av = a.category.toLowerCase(); bv = b.category.toLowerCase(); break;
    }
    if (av < bv) return -1;
    if (av > bv) return 1;
    return 0;
  };

  const expenseAccounts = [...new Set([...accounts, ...expenses.map(expense => expense.account)])]
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));

  // Apply account, category, payment status and date filters before sorting
  const filteredExpenses = expenses.filter((e) => {
    if (accountFilter && e.account !== accountFilter) return false;
    if (categoryFilter && e.category !== categoryFilter) return false;
    const paymentStatus = e.paid ? 'Paid' : getExpensePaidAmount(e) > 0 ? 'Partially Paid' : 'Unpaid';
    if (!paymentFilters.includes(paymentStatus)) return false;
    if (fromDate) {
      const eDate = new Date(e.dueDate);
      const fDate = new Date(fromDate);
      eDate.setHours(0,0,0,0);
      fDate.setHours(0,0,0,0);
      if (eDate < fDate) return false;
    }
    if (toDate) {
      const eDate = new Date(e.dueDate);
      const tDate = new Date(toDate);
      eDate.setHours(0,0,0,0);
      tDate.setHours(0,0,0,0);
      if (eDate > tDate) return false;
    }
    return true;
  });

  const periodFilteredExpenses = displayedPayPeriod
    ? filteredExpenses.filter(expense => {
        const due = new Date(`${expense.dueDate}T00:00:00`);
        return due >= displayedPayPeriod.start && due < displayedPayPeriod.end;
      })
    : filteredExpenses;
  const sortedExpenses = [...periodFilteredExpenses].sort((a, b) => {
    const cmp = compareValues(a, b, sortField);
    return sortDir === 'asc' ? cmp : -cmp;
  });
  const paydayDividerForExpense = (index: number) => {
    if (expensePeriodView !== 'all' || !primaryPayDate || sortField !== 'dueDate' || sortDir !== 'asc') return null;
    const previousDate = index === 0 ? null : new Date(`${sortedExpenses[index - 1].dueDate}T00:00:00`);
    const currentDate = new Date(`${sortedExpenses[index].dueDate}T00:00:00`);
    let payday = new Date(primaryPayDate);
    payday.setHours(0, 0, 0, 0);
    while (previousDate && payday <= previousDate) {
      payday = getAdjustedPayDate(toDateKey(addMonthsClamped(payday, 1)), primaryIncome?.isSalary ?? false, bankHolidayDates);
      payday.setHours(0, 0, 0, 0);
    }
    return payday <= currentDate ? payday : null;
  };

  const incomeCardRef = useRef<HTMLDivElement>(null);
  const expensesCardRef = useRef<HTMLDivElement>(null);
  const categoryCardRef = useRef<HTMLDivElement>(null);
  const savingsCardRef = useRef<HTMLDivElement>(null);

  const handleSort = (field: typeof sortField) => {
    if (sortField === field) {
      setSortDir(sortDir === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  const renderSortIcon = (field: typeof sortField) => {
    if (sortField !== field) return <span className="sort-icon muted">↕︎</span>;
    return (
      <span className={`sort-icon ${sortDir}`}>
        {sortDir === 'asc' ? '↑' : '↓'}
      </span>
    );
  };

  return (
    <div className={`app ${sidebarCollapsed ? 'sidebar-is-collapsed' : ''}`}>
      <aside className="app-sidebar">
        <div className="sidebar-brand">
          <span className="brand-mark"><Home size={22} /></span>
          <span className="brand-copy">
            <span className="brand-name">The Mawdsley's</span>
            <span className="brand-tagline">Home · Plans · Progress</span>
          </span>
        </div>
        <button
          className="sidebar-collapse-toggle"
          type="button"
          onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}
          aria-label={sidebarCollapsed ? 'Expand navigation' : 'Collapse navigation'}
          title={sidebarCollapsed ? 'Expand navigation' : 'Collapse navigation'}
        >
          {sidebarCollapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
        </button>
        <nav className="sidebar-nav" aria-label="Primary navigation">
          <button
            className={`sidebar-link ${activeNavigation === 'Overview' ? 'active' : ''}`}
            aria-current={activeNavigation === 'Overview' ? 'page' : undefined}
            aria-label="Overview"
            onClick={() => {
              setActiveNavigation('Overview');
              setActiveWorkspace('overview');
              requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
            }}
          >
            <LayoutDashboard size={19} />
            <span>Overview</span>
          </button>
          <button className={`sidebar-link ${activeNavigation === 'Income' ? 'active' : ''}`} aria-current={activeNavigation === 'Income' ? 'page' : undefined} aria-label="Income" onClick={() => {
            setActiveNavigation('Income');
            setActiveWorkspace('overview');
            window.setTimeout(() => incomeCardRef.current?.scrollIntoView({ behavior: 'smooth' }), 0);
          }}>
            <TrendingUp size={19} />
            <span>Income</span>
          </button>
          <button className={`sidebar-link ${activeNavigation === 'Expenditure' ? 'active' : ''}`} aria-current={activeNavigation === 'Expenditure' ? 'page' : undefined} aria-label="Expenditure" onClick={() => {
            setActiveNavigation('Expenditure');
            setActiveWorkspace('overview');
            window.setTimeout(() => document.querySelector('.expense-section')?.scrollIntoView({ behavior: 'smooth' }), 0);
          }}>
            <ReceiptText size={19} />
            <span>Expenditure</span>
          </button>
          <button className={`sidebar-link ${activeNavigation === 'Savings' ? 'active' : ''}`} aria-current={activeNavigation === 'Savings' ? 'page' : undefined} aria-label="Savings" onClick={() => {
            setActiveNavigation('Savings');
            setActiveWorkspace('overview');
            window.setTimeout(() => savingsCardRef.current?.scrollIntoView({ behavior: 'smooth' }), 0);
          }}>
            <PiggyBank size={19} />
            <span>Savings</span>
          </button>
          <button
            className={`sidebar-link ${activeNavigation === 'Renovation' ? 'active' : ''}`}
            aria-current={activeNavigation === 'Renovation' ? 'page' : undefined}
            aria-label="Renovation"
            onClick={() => {
              setActiveNavigation('Renovation');
              setActiveWorkspace('renovation');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          >
            <Hammer size={19} />
            <span>Renovation</span>
          </button>
        </nav>
        <div className="sidebar-footer">
          <div className="household-avatar"><Home size={18} /></div>
          <div>
            <strong>Our household</strong>
            <span>Shared monthly plan</span>
          </div>
        </div>
      </aside>

      <div className="app-workspace">
        {activeWorkspace === 'overview' && <header className="app-header">
          <div className="header-content">
            <div>
              <h1 className="brand-title">The Mawdsley's Income &amp; Expenditure</h1>

            </div>

          </div>
        </header>}

        <main className={activeWorkspace === 'renovation' ? 'renovation-main' : 'app-main'}>
        {activeWorkspace === 'renovation' ? (
          <RenovationPlanner currentSavings={totalSavings} />
        ) : (
        <>
        <section className="summary-strip" aria-label="Monthly summary">
          <div className="summary-metric metric-income">
            <div className="metric-icon"><TrendingUp size={19} /></div>
            <div>
              <span>Monthly Income</span>
              <strong>{formatCurrency(totalIncome)}</strong>
              <small>{incomes.length} income source{incomes.length === 1 ? '' : 's'}</small>
            </div>
          </div>
          <div className="summary-metric metric-committed">
            <div className="metric-icon"><TrendingDown size={19} /></div>
            <div>
              <span>Monthly Expenditure</span>
              <strong>{formatCurrency(totalExpenditure)}</strong>
              <small>{totalIncome > 0 ? `${Math.round((totalExpenditure / totalIncome) * 100)}% of income` : 'No income set'}</small>
            </div>
          </div>
          <div className="summary-metric metric-remaining">
            <div className="metric-icon"><CircleDollarSign size={19} /></div>
            <div>
              <span>Remaining</span>
              <strong>{formatCurrency(remainingIncome)}</strong>
              <small>After regular outgoings</small>
            </div>
          </div>
          <div className="summary-metric metric-cashflow">
            <div className="metric-icon"><CalendarDays size={19} /></div>
            <div>
              <span>Left to go out</span>
              <strong>{cashflowLoading ? 'Loading…' : allowancePayments.error ? 'Unavailable' : formatCurrency(leftToGoOut)}</strong>
              {allowancePayments.error ? <small role="alert">{allowancePayments.error} <button className="btn-control" onClick={() => setAllowancePaymentsRevision(value => value + 1)}>Retry</button></small> : !cashflowLoading && <details className="cashflow-breakdown"><summary>Includes bills and allowances</summary>
                <div><span>Outstanding expenses</span><b>{formatCurrency(unpaidExpensesDueBeforePayday)}</b></div>
                <div><span>{allowancesLastSaved.allowanceName1}</span><b>{formatCurrency(remainingPersonal1)}</b></div>
                <div><span>{allowancesLastSaved.allowanceName2}</span><b>{formatCurrency(remainingPersonal2)}</b></div>
                <div><span>Household transfers still to send</span><b>{formatCurrency(remainingHousehold)}</b></div>
                <small>Current pay month{!payPeriod ? ' · set a primary monthly income to include allowances' : ''}</small>
              </details>}
              <small>{daysUntilPayday !== null
                ? <b className="payday-countdown">Payday in {daysUntilPayday} day{daysUntilPayday !== 1 ? 's' : ''}</b>
                : 'Payday not set'}</small>
            </div>
          </div>
          <div className="summary-metric metric-savings">
            <div className="metric-icon"><PiggyBank size={19} /></div>
            <div>
              <span>Savings</span>
              <strong>{formatCurrency(totalSavings)}</strong>
              <small>{savings.length} account{savings.length === 1 ? '' : 's'}</small>
            </div>
          </div>
        </section>

        {/* Dashboard Grid */}
        <div className={`dashboard-grid${dashboardCollapsed ? ' dashboard-grid-collapsed' : ''}`}>
          <div className="dashboard-column dashboard-column-left">
            {/* Income Card */}
            <div
            ref={incomeCardRef}
            className={`dashboard-card income-card${dashboardCollapsed ? ' collapsed' : ''}`}
            >
            <div
              className="card-header clickable"
              role="button"
              tabIndex={0}
              aria-expanded={!dashboardCollapsed}
              onClick={() => toggleDashboardCollapsed(incomeCardRef)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  toggleDashboardCollapsed(incomeCardRef);
                }
              }}
            >
              <span className="card-title">
                <span className="card-icon"><TrendingUp size={18} /></span>
                Income
              </span>
              <div className="card-header-right">
                {dashboardCollapsed ? (
                  <span className="card-summary-value">{formatCurrency(totalIncome)}</span>
                ) : (
                  <button
                    className="btn-add"
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowIncomeModal(true);
                    }}
                    aria-label="Add income"
                  >
                    <Plus size={18} />
                    <span className="btn-add-label">Add income</span>
                  </button>
                )}
                <button
                  className="btn-icon btn-collapse"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleDashboardCollapsed(incomeCardRef);
                  }}
                  title={dashboardCollapsed ? 'Expand dashboard' : 'Collapse dashboard'}
                  aria-expanded={!dashboardCollapsed}
                >
                  {dashboardCollapsed ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
                </button>
              </div>
            </div>

            {!dashboardCollapsed && (
              <>
                {/* Individual Income Items */}
                <div className="income-list">
                  {incomes.map((income) => (
                    <div key={income.id} className="income-item">
                      <div className="income-header">
                        <div className="income-heading">
                          <div className="income-name">{income.from}</div>
                          {(income.isPrimary || income.isSalary) && (
                            <div className="income-badges">
                              {income.isPrimary && <span className="primary-badge"><Star size={11} /> Primary</span>}
                              {income.isSalary && <span className="salary-badge">Salary</span>}
                            </div>
                          )}
                        </div>
                        <div className="income-actions">
                          <button
                            className="btn-icon"
                            onClick={() => openEditIncome(income)}
                            title="Edit income"
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            className="btn-icon"
                            onClick={() => deleteIncome(income.id)}
                            title="Delete income"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                      <div className="income-info-row">
                        <div className="income-amount">{formatCurrency(income.amount)}</div>
                        <div className="income-details">
                          {income.frequency} · Next: {formatDate(toDateKey(getAdjustedPayDate(income.dueDate, income.isSalary, bankHolidayDates)))}
                          {income.isSalary && toDateKey(getAdjustedPayDate(income.dueDate, income.isSalary, bankHolidayDates)) !== income.dueDate && (
                            <small>Adjusted from {formatDate(income.dueDate)}</small>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                  {incomes.length === 0 && (
                    <div style={{ color: 'var(--text-muted)', fontSize: '0.9rem', padding: '1rem 0' }}>
                      No income sources yet
                    </div>
                  )}
                </div>

                {/* Inline total income */}
                <div className="card-footer-summary income-footer">
                  <div className="summary-icon"><TrendingUp size={20} /></div>
                  <div className="summary-footer-text">
                    <div className="summary-label">Total Income</div>
                    <div className="summary-amount">{formatCurrency(totalIncome)}</div>
                  </div>
                </div>
              </>
            )}
            </div>

            {/* Expenses Card */}
            <div
            ref={expensesCardRef}
            className={`dashboard-card expenses-card${dashboardCollapsed ? ' collapsed' : ''}`}
            >
            <div
              className="card-header clickable"
              role="button"
              tabIndex={0}
              aria-expanded={!dashboardCollapsed}
              onClick={() => toggleDashboardCollapsed(expensesCardRef)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  toggleDashboardCollapsed(expensesCardRef);
                }
              }}
            >
              <span className="card-title">
                <span className="card-icon"><WalletCards size={18} /></span>
                Expenditure
              </span>
              <div className="card-header-right">
                {dashboardCollapsed ? (
                  <span className="card-summary-value">{formatCurrency(totalExpenditure)}</span>
                ) : null}
                <button
                  className="btn-icon btn-collapse"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleDashboardCollapsed(expensesCardRef);
                  }}
                  title={dashboardCollapsed ? 'Expand dashboard' : 'Collapse dashboard'}
                  aria-expanded={!dashboardCollapsed}
                >
                  {dashboardCollapsed ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
                </button>
              </div>
            </div>

            {!dashboardCollapsed && (
              <>
                {/* Allowances Section */}
                <div className="expense-section-container">
                  <div
                    className="expense-section-header clickable"
                    role="button"
                    tabIndex={0}
                    aria-expanded={allowancesExpanded}
                    onClick={() => setAllowancesExpanded(!allowancesExpanded)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setAllowancesExpanded(!allowancesExpanded);
                      }
                    }}
                  >
                    <span className="section-name">Allowances</span>
                    <div className="section-right">
                      <span className="section-total">{formatCurrency(totalAllowances)}</span>
                      <span className={`expand-icon ${allowancesExpanded ? 'expanded' : ''}`}><ChevronUp size={15} /></span>
                    </div>
                  </div>
                  {allowancesExpanded && (
                    <div className="expense-section-content">
                      <div className="allowance-pay-month">
                        <strong>Current pay month</strong>
                        {weeklyAllowanceSchedule.length > 0 && <span>{formatPayDate(weeklyAllowanceSchedule[0].start)} – {formatPayDate(weeklyAllowanceSchedule[weeklyAllowanceSchedule.length - 1].end)}</span>}
                      </div>
                      <section className="allowance-group personal-allowances-group">
                        <h3>Personal money</h3>
                        <p className="allowance-hint">A monthly allowance for each person to spend however they wish. Pay it all at once or in smaller amounts throughout the pay month.</p>
                        {weeklyAllowanceSchedule.length > 0 ? <div className="personal-allowance-grid">
                          {[1, 2].map(person => <PersonalAllowance onPaymentsChange={() => setAllowancePaymentsRevision(value => value + 1)} key={`${person}-${toDateKey(weeklyAllowanceSchedule[0].start)}`} person={person}
                            onSaveName={() => void saveAllowanceName(person)} nameSaving={savingAllowanceName === person || isSavingAllowances}
                            nameSaveDisabled={!allowancesLoaded || savingAllowanceName !== null || savingAllowanceAmount !== null || isSavingAllowances}
                            nameDirty={person === 1 ? allowanceName1 !== allowancesLastSaved.allowanceName1 : allowanceName2 !== allowancesLastSaved.allowanceName2}
                            nameError={allowanceNameErrors[person] || ''}
                            name={person === 1 ? allowanceName1 : allowanceName2} onNameChange={person === 1 ? setAllowanceName1 : setAllowanceName2}
                            onSaveAmount={() => void saveAllowanceAmount(person)} amountSaving={savingAllowanceAmount === person || isSavingAllowances}
                            amountSaveDisabled={!allowancesLoaded || savingAllowanceAmount !== null || savingAllowanceName !== null || isSavingAllowances}
                            amountDirty={person === 1 ? allowance1 !== allowancesLastSaved.allowance1 : allowance2 !== allowancesLastSaved.allowance2}
                            amountError={allowanceAmountErrors[person] || ''}
                            allowance={person === 1 ? allowance1 : allowance2} onChange={person === 1 ? setAllowance1 : setAllowance2}
                            periodStart={toDateKey(weeklyAllowanceSchedule[0].start)} periodEnd={toDateKey(weeklyAllowanceSchedule[weeklyAllowanceSchedule.length - 1].end)}
                            cloudEnabled={supabaseEnabled} budgetSaved={allowancesLoaded && !allowancesDirty && !isSavingAllowances} />)}
                        </div> : <>
                          <p className="allowance-hint">Set a primary monthly income to track payments by pay month.</p>
                          {[1, 2].map(person => <div className="allowance-item" key={person}><label className="allowance-name-field">Allowance name<input type="text" maxLength={60} aria-label={`Personal allowance ${person} name`} value={person === 1 ? allowanceName1 : allowanceName2} onChange={e => (person === 1 ? setAllowanceName1 : setAllowanceName2)(e.target.value)} /></label><label htmlFor={`allowance-${person}`}>Monthly amount</label><div className="currency-input"><span className="currency-symbol">£</span><input id={`allowance-${person}`} type="number" min="0" step="0.01" value={person === 1 ? allowance1 : allowance2} onChange={e => (person === 1 ? setAllowance1 : setAllowance2)(e.target.value)} /></div></div>)}
                        </>}
                        <p className="allowance-hint">Paid out records money handed over, not personal spending. Recording it does not add another expense.</p>
                      </section>
                      <section className="allowance-group household-allowances-group">
                        <h3>Household spending</h3>
                        <p className="allowance-hint">Food, Kids, Eating Out and Fuel only. This budget and its weekly transfers are separate from both personal allowances.</p>
                      <div className="allowance-item">
                        <label htmlFor="household-allowance">Food, Kids, Eating Out and Fuel<small>Monthly household budget</small></label>
                        <div className="currency-input">
                          <span className="currency-symbol">£</span>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            placeholder="0.00"
                            id="household-allowance"
                            value={foodKidsFuel}
                            onChange={(e) => setFoodKidsFuel(e.target.value)}
                          />
                        </div>
                      </div>
                      {weeklyAllowanceSchedule.length > 0 && (
                        <HouseholdTransfers onPaymentsChange={() => setAllowancePaymentsRevision(value => value + 1)} key={toDateKey(weeklyAllowanceSchedule[0].start)} weeks={weeklyAllowanceSchedule}
                          cloudEnabled={supabaseEnabled} budgetSaved={allowancesLoaded && !allowancesDirty && !isSavingAllowances} />
                      )}

                      </section>

                      <div className="allowance-actions">
                        <button
                          className="btn-control"
                          onClick={saveAllowances}
                          disabled={isSavingAllowances || savingAllowanceName !== null || savingAllowanceAmount !== null || !allowancesDirty}
                          title={supabaseEnabled ? 'Save allowances to Supabase' : 'Save allowances locally'}
                        >
                          {isSavingAllowances ? 'Saving…' : 'Save allowances'}
                        </button>
                        <div className="allowance-status" aria-live="polite">
                          {supabaseEnabled && !allowancesLoaded ? (
                            <span>Loading…</span>
                          ) : allowancesSaveError ? (
                            <span className="allowance-status-error">{allowancesSaveError}</span>
                          ) : allowancesDirty ? (
                            <span className="allowance-status-unsaved">Unsaved changes</span>
                          ) : (
                            <span className="allowance-status-saved">Saved</span>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Expenses Breakdown Section */}
                <div className="expense-section-container">
                  <div
                    className="expense-section-header clickable"
                    role="button"
                    tabIndex={0}
                    aria-expanded={expensesBreakdownExpanded}
                    onClick={() => setExpensesBreakdownExpanded(!expensesBreakdownExpanded)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setExpensesBreakdownExpanded(!expensesBreakdownExpanded);
                      }
                    }}
                  >
                    <span className="section-name">Expenses</span>
                    <div className="section-right">
                      <span className="section-total">{formatCurrency(totalExpenses)}</span>
                      <span className={`expand-icon ${expensesBreakdownExpanded ? 'expanded' : ''}`}><ChevronUp size={15} /></span>
                    </div>
                  </div>
                  {expensesBreakdownExpanded && (
                    <div className="expense-section-content">
                      <div className="breakdown-label">Breakdown by Account</div>
                      {Object.entries(expensesByAccount).map(([account, amount]) => (
                        <div key={account} className="account-breakdown-item">
                          <span className="account-icon"><WalletCards size={14} /></span>
                          <span className="account-name">{account}</span>
                          <span className="account-amount">{formatCurrency(amount)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Inline total expenses box to mirror income */}
                <div className="card-footer-summary expenses-footer">
                  <div className="summary-icon"><TrendingDown size={20} /></div>
                  <div className="summary-footer-text">
                    <div className="summary-label">Total Expenditure</div>
                    <div className="summary-amount">{formatCurrency(totalExpenditure)}</div>
                  </div>
                </div>
              </>
            )}
            </div>
          </div>

          <div className="dashboard-column dashboard-column-right">
            {/* Spending by Category */}
            <div
            ref={categoryCardRef}
            className={`dashboard-card category-card${dashboardCollapsed ? ' collapsed' : ''}`}
            >
            <div
              className="card-header clickable"
              role="button"
              tabIndex={0}
              aria-expanded={!dashboardCollapsed}
              onClick={() => toggleDashboardCollapsed(categoryCardRef)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  toggleDashboardCollapsed(categoryCardRef);
                }
              }}
            >
              <span className="card-title">
                <span className="card-icon"><Sparkles size={18} /></span>
                Spending by Category
              </span>
              <div className="card-header-right">
                {dashboardCollapsed && (
                  <span className="card-summary-value">{formatCurrency(totalExpenses)}</span>
                )}
                <button
                  className="btn-icon btn-collapse"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleDashboardCollapsed(categoryCardRef);
                  }}
                  title={dashboardCollapsed ? 'Expand dashboard' : 'Collapse dashboard'}
                  aria-expanded={!dashboardCollapsed}
                >
                  {dashboardCollapsed ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
                </button>
              </div>
            </div>

            {!dashboardCollapsed && (
              <div className="category-chart">
                {sortedCategories.length === 0 ? (
                  <div style={{ padding: '1rem 0', color: 'var(--text-muted)', fontSize: '0.9rem' }}>
                    No expenses yet
                  </div>
                ) : (
                  <>
                    <div className="category-chart-summary">
                      <div
                        className="category-donut"
                        onMouseLeave={() => setHoveredCategory(null)}
                        aria-label={`Total spending ${formatCurrency(totalExpenses)}`}
                      >
                        <svg
                          className="category-donut-svg"
                          viewBox="0 0 240 240"
                          role="img"
                          aria-label="Spending by category. Focus a segment for details."
                        >
                  {categorySegments.map((segment) => (
                    <circle
                      key={segment.category}
                      className="category-donut-segment"
                      cx="120"
                      cy="120"
                      r="86"
                      fill="none"
                      stroke={segment.color}
                      strokeWidth="34"
                      strokeDasharray={`${segment.length} ${100 - segment.length}`}
                      strokeDashoffset={-segment.offset}
                      pathLength="100"
                      tabIndex={0}
                      role="button"
                      onClick={() => showCategoryExpenses(segment.category)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          showCategoryExpenses(segment.category);
                        }
                      }}
                      aria-label={`${segment.category}: ${formatCurrency(segment.amount)}, ${segment.percentage.toFixed(1)}%`}
                      onMouseEnter={() => setHoveredCategory(segment.category)}
                      onFocus={() => setHoveredCategory(segment.category)}
                      onBlur={() => setHoveredCategory(null)}
                    >
                      <title>{`${segment.category}: ${formatCurrency(segment.amount)} (${segment.percentage.toFixed(1)}%)`}</title>
                    </circle>
                  ))}
                        </svg>
                        <div className="category-donut-hole">
                          {hoveredCategoryDetails ? (
                            <>
                              <strong>{formatCurrency(hoveredCategoryDetails.amount)}</strong>
                              <span>{hoveredCategoryDetails.category}</span>
                              <small>{hoveredCategoryDetails.percentage.toFixed(1)}% of total</small>
                            </>
                          ) : (
                            <>
                              <strong>{formatCurrency(totalExpenses)}</strong>
                              <span>Total spent</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}
            </div>

            {/* Savings Card */}
            <div
            ref={savingsCardRef}
            className={`dashboard-card savings-card${dashboardCollapsed ? ' collapsed' : ''}`}
            >
            <div
              className="card-header clickable"
              role="button"
              tabIndex={0}
              aria-expanded={!dashboardCollapsed}
              onClick={() => toggleDashboardCollapsed(savingsCardRef)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  toggleDashboardCollapsed(savingsCardRef);
                }
              }}
            >
              <span className="card-title">
                <span className="card-icon"><PiggyBank size={18} /></span>
                Savings
              </span>
              <div className="card-header-right">
                {dashboardCollapsed ? (
                  <span className="card-summary-value">{formatCurrency(totalSavings)}</span>
                ) : (
                  <button
                    className="btn-add"
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowSavingsModal(true);
                    }}
                    aria-label="Add savings account"
                  >
                    <Plus size={18} />
                    <span className="btn-add-label">Add savings</span>
                  </button>
                )}
                <button
                  className="btn-icon btn-collapse"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleDashboardCollapsed(savingsCardRef);
                  }}
                  title={dashboardCollapsed ? 'Expand dashboard' : 'Collapse dashboard'}
                  aria-expanded={!dashboardCollapsed}
                >
                  {dashboardCollapsed ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
                </button>
              </div>
            </div>

            {!dashboardCollapsed && (
              <>
                {/* Individual Savings Accounts */}
                <div className="savings-accounts-list">
                  {savings.map((account) => {
                    const monthlyInterest = account.interestRate && !account.isVariableRate
                      ? (account.balance * account.interestRate / 100) / 12
                      : 0;

                    return (
                      <div key={account.id} className="savings-account-item">
                        <div className="savings-account-header">
                          <div className="savings-account-name">{account.name}</div>
                          <div className="savings-account-actions">
                            <button
                              className="btn-icon"
                              onClick={() => openEditSavings(account)}
                              title="Edit account"
                            >
                              <Pencil size={14} />
                            </button>
                            <button
                              className="btn-icon"
                              onClick={() => deleteSavingsAccount(account.id)}
                              title="Delete account"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                        <div className="savings-account-type">{account.accountType}</div>
                        <div className="savings-account-balance">{formatCurrency(account.balance)}</div>
                        <div className="savings-account-interest">
                          {account.isVariableRate ? (
                            <>Variable return</>
                          ) : (
                            <>
                              {account.interestRate}% • {formatCurrency(monthlyInterest)}/mo interest payable
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  {savings.length === 0 && (
                    <div style={{ color: 'var(--text-muted)', fontSize: '0.9rem', padding: '1rem 0' }}>
                      No savings accounts yet
                    </div>
                  )}
                </div>

                {/* Total Savings Footer */}
                <div className="card-footer-summary savings-footer">
                  <div className="summary-icon"><PiggyBank size={20} /></div>
                  <div className="summary-footer-text">
                    <div className="summary-label">Total Savings</div>
                    <div className="summary-amount">{formatCurrency(totalSavings)}</div>
                  </div>
                </div>
              </>
            )}
            </div>
          </div>
        </div>

        {/* All Expenses Table */}
        <div ref={expenseListRef} className={`expense-section${expensesCollapsed ? ' collapsed' : ''}`}>
          <div
            className="section-header clickable"
            role="button"
            tabIndex={0}
            aria-expanded={!expensesCollapsed}
            aria-controls="all-expenses-content"
            onClick={toggleExpensesCollapsed}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                toggleExpensesCollapsed();
              }
            }}
          >
            <h2 className="section-title">
              <span><ReceiptText size={21} /></span>
              Monthly expenses
            </h2>
            <div className="section-actions">
              {!expensesCollapsed && (
                <button
                  className="btn-add"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowExpenseModal(true);
                  }}
                  aria-label="Add expense"
                >
                  <Plus size={18} />
                  <span className="btn-add-label">Add expenditure</span>
                </button>
              )}
              <button
                className="btn-icon btn-collapse"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleExpensesCollapsed();
                }}
                title={expensesCollapsed ? 'Expand expenses' : 'Collapse expenses'}
                aria-expanded={!expensesCollapsed}
                aria-controls="all-expenses-content"
              >
                {expensesCollapsed ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
              </button>
            </div>
          </div>

          {!expensesCollapsed && (
            <div id="all-expenses-content">
              {categoryFilter && (
                <div className="category-filter-summary" role="status">
                  <span>Category: <b>{categoryFilter}</b></span>
                  <button className="btn-control" onClick={() => setCategoryFilter(null)}>Show all categories</button>
                </div>
              )}
              <div className="table-controls">
                <div className="expense-period-controls" role="group" aria-label="Expense pay month view">
                  <button className="btn-control" onClick={() => { setExpensePeriodView('current'); setFromDate(''); setToDate(''); }} aria-pressed={expensePeriodView === 'current'}>Current pay month</button>
                  <button className="btn-control" onClick={() => { setExpensePeriodView('all'); setFromDate(''); setToDate(''); }} aria-pressed={expensePeriodView === 'all'}>All expenses</button>
                </div>
                <button className="btn-control" onClick={exportToExcel}><Download size={15} /> Export</button>
                <button className="btn-control" onClick={newCycle}><RotateCcw size={15} /> New cycle</button>
                <button className="btn-control" onClick={markAllUnpaid}>Mark all unpaid</button>
                <button className="btn-control" onClick={markAllPaid}>Mark all paid</button>
                <label className="account-filter" htmlFor="expense-account-filter">
                  Account
                  <select
                    id="expense-account-filter"
                    className="form-select"
                    value={accountFilter}
                    onChange={(event) => setAccountFilter(event.target.value)}
                  >
                    <option value="">All accounts</option>
                    {expenseAccounts.map(account => (
                      <option key={account} value={account}>{account}</option>
                    ))}
                  </select>
                </label>
                <fieldset className="payment-filters">
                  <legend>Payment status</legend>
                  {['Paid', 'Unpaid', 'Partially Paid'].map((status) => (
                    <label key={status}>
                      <input
                        type="checkbox"
                        checked={paymentFilters.includes(status)}
                        onChange={() => setPaymentFilters((selected) =>
                          selected.includes(status)
                            ? selected.filter((item) => item !== status)
                            : [...selected, status],
                        )}
                      />
                      {status}
                    </label>
                  ))}
                </fieldset>
                <div className="date-range">
                  <span className="date-range-label"><CalendarDays size={15} /> Date range</span>
                  <label className="date-range-field">From<input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} /></label>
                  <label className="date-range-field">To<input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} /></label>
                  <button
                    className="btn-control btn-clear-date-range"
                    onClick={() => { setFromDate(''); setToDate(''); }}
                    title="Clear date range"
                  >
                    Clear
                  </button>
                </div>
              </div>

              {expenses.length === 0 ? (
                <div className="empty-state">
                  <p>No expenses yet. Add your first expense above!</p>
                </div>
              ) : sortedExpenses.length === 0 ? (
                <div className="empty-state" role="status">
                  <p>No expenses match the selected filters.</p>
                </div>
              ) : (
                <table className="expense-table">
                  <thead>
                    <tr>
                      <th
                        onClick={() => handleSort('paid')}
                        className="sortable"
                        title="Sort by Paid"
                      >
                        Paid {renderSortIcon('paid')}
                      </th>
                      <th
                        onClick={() => handleSort('payee')}
                        className="sortable"
                        title="Sort by Payee"
                      >
                        Payee {renderSortIcon('payee')}
                      </th>
                      <th
                        onClick={() => handleSort('amount')}
                        className="sortable"
                        title="Sort by Amount"
                      >
                        Amount {renderSortIcon('amount')}
                      </th>
                      <th
                        onClick={() => handleSort('dueDate')}
                        className="sortable"
                        title="Sort by Next Due Date"
                      >
                        Next Due Date {renderSortIcon('dueDate')}
                      </th>
                      <th
                        onClick={() => handleSort('frequency')}
                        className="sortable"
                        title="Sort by Frequency"
                      >
                        Frequency {renderSortIcon('frequency')}
                      </th>
                      <th
                        onClick={() => handleSort('account')}
                        className="sortable"
                        title="Sort by Account"
                      >
                        Account {renderSortIcon('account')}
                      </th>
                      <th
                        onClick={() => handleSort('category')}
                        className="sortable"
                        title="Sort by Category"
                      >
                        Category {renderSortIcon('category')}
                      </th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedExpenses.map((expense, index) => (
                      <Fragment key={expense.id}>
                      {paydayDividerForExpense(index) && (
                          <tr className="payday-divider-row">
                            <td colSpan={8}><span>Payday · {formatDate(toDateKey(paydayDividerForExpense(index)!))} · start of new pay month</span></td>
                          </tr>
                        )}
                      <tr
                        className={expense.paid ? 'expense-row-paid' : getExpensePaidAmount(expense) > 0 ? 'expense-row-part-paid' : 'expense-row-unpaid'}
                      >
                        <td data-label="Paid">
                          <div className="payment-status-cell">
                            <input
                              type="checkbox"
                              className="paid-checkbox"
                              checked={expense.paid}
                              onChange={() => togglePaid(expense.id)}
                              aria-label={`Mark ${expense.payee} as ${expense.paid ? 'unpaid' : 'paid'}`}
                            />

                          </div>
                        </td>
                        <td data-label="Payee">{expense.payee}
                          {!!expense.payments?.length && <details className="expense-payment-details">
                            <summary>{expense.payments.length} payment{expense.payments.length === 1 ? '' : 's'} recorded</summary>
                            <ul>{expense.payments.map(payment => <li key={payment.id}>
                              <strong>{formatCurrency(payment.amount)}</strong> · {payment.date ? formatDate(payment.date) : 'Date not recorded'}
                              {payment.note && <p>{payment.note}</p>}
                            </li>)}</ul>
                          </details>}
                        </td>
                        <td data-label="Amount" style={{ fontWeight: 700, color: 'var(--text)' }}>
                          <div className="expense-amount-cell">
                            <div className="expense-amount-details">
                              <span className="expense-amount-value">{formatCurrency(expense.amount)}</span>
                              {getExpenseRemainingAmount(expense) > 0 && getExpensePaidAmount(expense) > 0 && (
                                <span className="expense-amount-remaining">
                                  {formatCurrency(getExpenseRemainingAmount(expense))} remaining
                                </span>
                              )}
                            </div>
                            <div className="expense-mobile-actions mobile-only">
                              <button
                                className="btn-edit"
                                onClick={() => openEditExpense(expense)}
                                title="Edit"
                                aria-label="Edit"
                              >
                                <Pencil size={13} />
                              </button>
                              <button
                                className="btn-delete"
                                onClick={() => requestDeleteExpense(expense.id)}
                                title="Delete"
                                aria-label="Delete"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </div>
                        </td>
                        <td data-label="Next Due" style={{ color: 'var(--text-secondary)' }}>
                          {formatDate(expense.dueDate)}
                        </td>
                        <td data-label="Frequency" style={{ color: 'var(--text-secondary)' }}>{expense.frequency === 'Custom' ? `Every ${expense.intervalCount ?? 1} ${expense.intervalUnit?.toLowerCase() ?? 'weeks'}` : expense.frequency}</td>
                        <td data-label="Account">
                          <span className={`account-badge ${expense.account.toLowerCase().replace(' ', '')}`}>
                            {expense.account}
                          </span>
                        </td>
                        <td data-label="Category">
                          <span
                            style={{ backgroundColor: categoryBadgeColors.get(expense.category) }}
                            className={`category-badge category-${expense.category
                              .toLowerCase()
                              .replace(/[^a-z0-9]+/g, '-')
                              .replace(/^-+|-+$/g, '')}`}
                          >
                            {expense.category}
                          </span>
                        </td>
                        <td data-label="Actions">
                          <button className="btn-edit" onClick={() => openEditExpense(expense)} aria-label="Edit expense"><Pencil size={13} /></button>
                          <button className="btn-delete" onClick={() => requestDeleteExpense(expense.id)}>
                            <Trash2 size={13} />
                          </button>
                        </td>
                      </tr>
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              )}
              <div className="displayed-expenses-total" aria-live="polite">
                <span className="displayed-expenses-total-badge">
                {paymentFilters.includes('Paid') ? 'Total (excl. allowances)' : 'Left to pay (excl. allowances)'}: {formatCurrency(periodFilteredExpenses.reduce((total, expense) => total + (paymentFilters.includes('Paid') ? expense.amount : getExpenseRemainingAmount(expense)), 0))}
                </span>
              </div>
            </div>
          )}
        </div>
        </>
        )}
        </main>
      </div>

      {/* Modals */}
      {showExpenseModal && <AddExpenseModal
        key={editingExpense?.id ?? "new"}
        isOpen={showExpenseModal}
        onClose={closeExpenseModal}
        onAdd={addExpense}
        accounts={accounts}
        onAddAccount={addAccount}
        editingExpense={editingExpense}
        onEdit={editExpense}
      />}
      {showIncomeModal && <AddIncomeModal
        key={editingIncome?.id ?? "new"}
        isOpen={showIncomeModal}
        onClose={closeIncomeModal}
        onAdd={addIncome}
        editingIncome={editingIncome}
        onEdit={editIncome}
        existingIncomes={incomes}
      />}
      {showSavingsModal && <AddSavingsModal
        key={editingSavings?.id ?? "new"}
        isOpen={showSavingsModal}
        onClose={closeSavingsModal}
        onAdd={addSavingsAccount}
        editingSavings={editingSavings}
        onEdit={editSavingsAccount}
      />}

      {/* Undo notification */}
      {undoTimer > 0 && undoExpenses && (
        <div className="undo-notification">
          <div className="undo-content">
            <span>New cycle applied! Undo in {undoTimer}s</span>
            <button className="btn-undo" onClick={undoNewCycle}>
              <Undo2 size={14} /> Undo
            </button>
          </div>
        </div>
      )}

      {/* New Cycle Confirmation Modal */}
      {showNewCycleConfirm && (
        <div className="modal-overlay" onClick={() => setShowNewCycleConfirm(false)}>
          <div className="confirm-modal" onClick={(e) => e.stopPropagation()}>
            <div className="confirm-icon"><RotateCcw size={22} /></div>
            <h2 className="confirm-title">Start New Cycle?</h2>
            <p className="confirm-message">
              This will mark expenses as <strong>unpaid</strong> and advance recurring due dates. Paid one-time expenses will be removed.
            </p>
            <div className="confirm-warning">
              <span className="warning-icon"><AlertTriangle size={16} /></span>
              <span>You'll have 10 seconds to undo this action</span>
            </div>
            <div className="confirm-actions">
              <button 
                className="btn-confirm-cancel" 
                onClick={() => setShowNewCycleConfirm(false)}
              >
                Cancel
              </button>
              <button 
                className="btn-confirm-proceed" 
                onClick={confirmNewCycle}
              >
                Start new cycle
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Expense Confirmation Modal */}
      {showDeleteExpenseConfirm && (
        <div
          className="modal-overlay"
          onClick={() => {
            setShowDeleteExpenseConfirm(false);
            setExpenseIdPendingDelete(null);
          }}
        >
          <div className="confirm-modal" onClick={(e) => e.stopPropagation()}>
            <div className="confirm-icon"><Trash2 size={22} /></div>
            <h2 className="confirm-title">Delete Expense?</h2>
            <p className="confirm-message">This will permanently delete the expense.</p>
            <div className="confirm-warning">
              <span className="warning-icon"><AlertTriangle size={16} /></span>
              <span>This action can't be undone</span>
            </div>
            <div className="confirm-actions">
              <button
                className="btn-confirm-cancel"
                onClick={() => {
                  setShowDeleteExpenseConfirm(false);
                  setExpenseIdPendingDelete(null);
                }}
              >
                Cancel
              </button>
              <button className="btn-confirm-proceed" onClick={confirmDeleteExpense}>
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
