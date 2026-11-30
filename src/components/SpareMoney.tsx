import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Calculator, Delete } from 'lucide-react';
import type { Expense, Income } from '../types/expense';
import { calculateSpareMoney, JOINT_OVERDRAFT } from '../utils/spareMoney';
import { applyBalanceKey } from '../utils/balanceKeypad';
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
  const replaceOnDigit = useRef(true);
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

  const valid = /^-?\d+(?:\.\d{0,2})?$/.test(draft) && Number.isFinite(Number(draft)) && Math.abs(Number(draft)) <= 9999999999.99;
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
      replaceOnDigit.current = true;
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

  return <section className="spare-money-card" aria-labelledby="spare-money-title">
    <button type="button" className="spare-money-heading spare-money-toggle"
      aria-label="Spare Money Calculator" aria-expanded={expanded} aria-controls="spare-money-breakdown"
      onClick={() => setExpanded(previous => !previous)}>
      <div>
        <span id="spare-money-title" className="spare-money-title"><span className="spare-money-sparkle" aria-hidden="true"><Calculator size={22} /></span>Spare Money Calculator</span>
      </div>
      <span className="spare-money-summary-actions">
      <output key={`${saved?.updated_at ?? "empty"}/${result?.spare ?? "pending"}`} className={`spare-money-result${result && result.spare < 0 ? ' is-negative' : ''}`} aria-live="polite">
        {pending ? 'Loading…' : unavailable ? 'Unavailable' : result ? money(result.spare) : '—'}
      </output>
      <ChevronDown className={`spare-money-chevron${expanded ? ' is-expanded' : ''}`} size={20} aria-hidden="true" />
      </span>
    </button>
        <p className="spare-money-intro">Enter your NatWest Joint account balance to work out how much spare money you have until your next payday.</p>


    <form className="spare-money-form calculator-form" onSubmit={event => { event.preventDefault(); void save(); }}>
      <div className="balance-calculator">
        <div className="balance-calculator-brand"><Calculator size={15} aria-hidden="true" /><span>NATWEST JOINT</span><span className="calculator-power-light" aria-hidden="true" /></div>
        <label htmlFor="natwest-joint-balance" className="balance-calculator-screen">Current NatWest Joint account balance (£)
          <span className="balance-calculator-display"><span aria-hidden="true">£</span>
            <input id="natwest-joint-balance" type="text" inputMode="decimal" autoComplete="off"
              value={draft} onChange={event => {
                if (/^-?\d{0,10}(?:\.\d{0,2})?$/.test(event.target.value)) {
                  setDraft(event.target.value); replaceOnDigit.current = false;
                }
              }} required disabled={balanceLoading || busy || !!loadError}
              aria-describedby="joint-balance-hint" placeholder="0.00" />
          </span>
        </label>
        <div className="balance-calculator-keys" role="group" aria-label="Balance calculator keypad">
          {[
            { key: 'clear', label: 'C', name: 'Clear balance' },
            { key: 'sign', label: '+/−', name: 'Toggle positive or negative balance' },
            { key: 'backspace', label: '⌫', name: 'Delete last digit' },
            ...['7', '8', '9', '4', '5', '6', '1', '2', '3', '0', '.'].map(key => ({ key, label: key, name: key === '.' ? 'Decimal point' : key })),
          ].map(({ key, label, name }) => <button key={key} type="button"
            className={`calculator-key${['clear', 'sign', 'backspace'].includes(key) ? ' calculator-key-function' : ''}`}
            aria-label={name} disabled={balanceLoading || busy || !!loadError}
            onClick={() => {
              const replace = replaceOnDigit.current && /^[\d.]$/.test(key);
              setDraft(previous => applyBalanceKey(replace ? '' : previous, key));
              replaceOnDigit.current = false;
              setSaveError('');
            }}>{key === 'backspace' ? <Delete size={20} aria-hidden="true" /> : label}</button>)}
          <button className="calculator-key calculator-key-equals" type="submit" aria-label="Calculate spare money"
            disabled={!valid || balanceLoading || busy || !!loadError}>
            <span aria-hidden="true">=</span><small>{busy ? 'Calculating…' : 'Calculate'}</small>
          </button>
        </div>
        <p className="calculator-keyboard-hint">Tap the keys or type your balance. Press = to calculate.</p>
      </div>
    </form>
    <p id="joint-balance-hint" className="spare-money-hint">Enter the balance before adding your overdraft, using a minus sign if overdrawn. The £200 overdraft is added automatically.</p>
    {saveError && <p role="alert">{saveError}</p>}
    {unavailable && <p role="alert">{unavailable} <button className="btn-control" type="button" onClick={() => loadError ? setRevision(value => value + 1) : window.location.reload()}>Retry</button></p>}
    {!pending && !saved && !loadError && <p>Ready when you are — enter your balance above to get started.</p>}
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
