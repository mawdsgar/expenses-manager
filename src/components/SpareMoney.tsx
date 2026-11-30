import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Sparkles } from 'lucide-react';
import type { Expense, Income } from '../types/expense';
import { calculateSpareMoney, JOINT_OVERDRAFT } from '../utils/spareMoney';
import './SpareMoney.css';

type Balance = { balance: number; updated_at: string };
const storageKey = 'natwestJointBalance';
const money = (amount: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(amount);

export function SpareMoney({ incomes, expenses, payday, today, bankHolidays, remainingAllowances, loading, error }: {
  incomes: Income[]; expenses: Expense[]; payday: Date | null; today: Date;
  bankHolidays: ReadonlySet<string>; remainingAllowances: number[];
  loading: boolean; error: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const [saved, setSaved] = useState<Balance | null>(null);
  const [draft, setDraft] = useState('');
  const [balanceLoading, setBalanceLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const inFlight = useRef(false);
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setBalanceLoading(true);
      setLoadError('');
      try {
        const stored = localStorage.getItem(storageKey);
        const balance = stored ? JSON.parse(stored) as Balance : null;
        if (balance && !Number.isFinite(balance.balance)) throw new Error('Invalid balance');
        if (!cancelled) {
          setSaved(balance);
          setDraft(balance ? balance.balance.toFixed(2) : '');
        }
      } catch {
        if (!cancelled) setLoadError('Could not load the joint account balance.');
      } finally {
        if (!cancelled) setBalanceLoading(false);
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [revision]);

  const valid = draft.trim() !== '' && Number.isFinite(Number(draft)) && Math.abs(Number(draft)) <= 9999999999.99;
  const save = async () => {
    if (!valid || inFlight.current || balanceLoading || loadError) return;
    inFlight.current = true;
    setBusy(true);
    setSaveError('');
    try {
      const balance: Balance = { balance: Math.round(Number(draft) * 100) / 100, updated_at: new Date().toISOString() };
      localStorage.setItem(storageKey, JSON.stringify(balance));
      setSaved(balance);
      setDraft(balance.balance.toFixed(2));
    } catch {
      setSaveError('Balance could not be saved. Please try again.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  const pending = loading || balanceLoading;
  const unavailable = error || loadError;
  const result = saved && payday && !pending && !unavailable ? calculateSpareMoney({
    balance: saved.balance, incomes, expenses, today, payday, bankHolidays, remainingAllowances,
  }) : null;
  const dirty = saved !== null && draft.trim() !== '' && Number(draft) !== saved.balance;

  return <section className="spare-money-card" aria-labelledby="spare-money-title">
    <button type="button" className="spare-money-heading spare-money-toggle"
      aria-label="Spare money until payday" aria-expanded={expanded} aria-controls="spare-money-breakdown"
      onClick={() => setExpanded(previous => !previous)}>
      <div>
        <span id="spare-money-title" className="spare-money-title"><span className="spare-money-sparkle" aria-hidden="true"><Sparkles size={22} /></span>Spare money until payday</span>
      </div>
      <span className="spare-money-summary-actions">
      <output key={`${saved?.updated_at ?? "empty"}/${result?.spare ?? "pending"}`} className={`spare-money-result${result && result.spare < 0 ? ' is-negative' : ''}`} aria-live="polite">
        {pending ? 'Loading…' : unavailable ? 'Unavailable' : result ? money(result.spare) : '—'}
      </output>
      <ChevronDown className={`spare-money-chevron${expanded ? ' is-expanded' : ''}`} size={20} aria-hidden="true" />
      </span>
    </button>
        <p className="spare-money-intro">Enter your NatWest Joint account balance to work out how much spare money you have until your next payday.</p>


    <form className="spare-money-form" onSubmit={event => { event.preventDefault(); void save(); }}>
      <label htmlFor="natwest-joint-balance">Current NatWest Joint account balance (£)
        <input id="natwest-joint-balance" type="number" step="0.01" min="-9999999999.99" max="9999999999.99"
          value={draft} onChange={event => setDraft(event.target.value)} required disabled={balanceLoading || busy || !!loadError}
          aria-describedby="joint-balance-hint" placeholder="Enter current balance" />
      </label>
      <button className="btn-control" type="submit" disabled={!valid || balanceLoading || busy || !!loadError}>{busy ? 'Calculating…' : 'Calculate spare money'}</button>
    </form>
    <p id="joint-balance-hint" className="spare-money-hint">Enter the balance before adding your overdraft, using a minus sign if overdrawn. The £200 overdraft is added automatically.</p>
    {saveError && <p role="alert">{saveError}</p>}
    {unavailable && <p role="alert">{unavailable} <button className="btn-control" type="button" onClick={() => loadError ? setRevision(value => value + 1) : window.location.reload()}>Retry</button></p>}
    {!pending && !saved && !loadError && <p>Ready when you are — enter your balance above to get started.</p>}
    {saved && <p className="spare-money-hint">Balance saved in this browser {new Date(saved.updated_at).toLocaleString('en-GB')}. Update it for a fresh calculation.{dirty ? ' Calculate again to update your result.' : ''}</p>}
    <div id="spare-money-breakdown" className="spare-money-content" hidden={!expanded}>
        <p>{payday ? `Before ${payday.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}` : 'Set a primary monthly income to calculate spare money.'}</p>
    {result && <div className="spare-money-breakdown">
      <div><span>Joint account balance</span><b>{money(saved!.balance)}</b></div>
      <div><span>Overdraft</span><b>+ {money(JOINT_OVERDRAFT)}</b></div>
      <div><span>Income still to come</span><b>+ {money(result.incoming)}</b></div>
      <div><span>Outstanding expenses</span><b>− {money(result.outgoing)}</b></div>
      <div><span>Allowances still to pay</span><b>− {money(result.allowances)}</b></div>
    </div>}
    <p className="spare-money-hint">Includes outstanding expenses across all accounts. The next primary payday starts a new period and is excluded.</p>
    </div>
  </section>;
}
