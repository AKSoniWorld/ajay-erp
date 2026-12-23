/** Loan arithmetic, the same on the screen, on the slip and in the books. Days are YYYY-MM-DD. */
const dayNum = (day: string) => Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
export const daysBetween = (from: string, to: string) => dayNum(to) - dayNum(from);

export const addMonths = (day: string, months: number) => {
  const d = new Date(`${day}T00:00:00Z`), m = d.getUTCMonth() + months, y = d.getUTCFullYear() + Math.floor(m / 12), mm = ((m % 12) + 12) % 12;
  const last = new Date(Date.UTC(y, mm + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, mm, Math.min(d.getUTCDate(), last))).toISOString().slice(0, 10);
};

/** Simple interest on `principal` for the days between two dates, at `ratePct` per month on a 30-day month, rounded to the paisa. */
export const interestFor = (principalPaise: number, ratePctPerMonth: number, fromDay: string, toDay: string) => {
  const days = daysBetween(fromDay, toDay);
  return days > 0 ? Math.round((principalPaise * ratePctPerMonth * days) / 3000) : 0;
};

/** Interest for one month (30 days). */
export const monthlyInterest = (principalPaise: number, ratePctPerMonth: number) => Math.round((principalPaise * ratePctPerMonth) / 100);

/** The rate that gives a typed amount of interest per month. Eight decimals, so that the amount comes back to the paisa. */
export const rateForInterest = (principalPaise: number, monthlyPaise: number) => (principalPaise > 0 ? Math.round((monthlyPaise / principalPaise) * 1e10) / 1e8 : 0);

/** 2 → "2%", 2.14285714 → "2.143%". */
export const ratePctText = (rate: number) => `${Number(rate.toFixed(3))}%`;

/** What the loan costs when nothing is paid before the due date. */
export function loanPlan(principalPaise: number, ratePctPerMonth: number, startDate: string, maturityDate: string) {
  const interestPaise = interestFor(principalPaise, ratePctPerMonth, startDate, maturityDate);
  return { monthlyPaise: monthlyInterest(principalPaise, ratePctPerMonth), days: daysBetween(startDate, maturityDate), interestPaise, totalPaise: principalPaise + interestPaise };
}
