# Money plan

**Status:** approved on 2026-12-09. This is a design only: there is no real-payment,
identity-check or cash-out code. Real money needs the legal sign-off in step 0, and
real-payment code needs a separate go-ahead before it is written.

This is not legal or tax advice. Every legal point needs a Canadian gaming lawyer
and an accountant to confirm it.

## Decisions

| Topic | Decision |
|---|---|
| Market | Canada only. Provinces to be cleared by the lawyer (Quebec likely excluded). |
| Company | None yet. Incorporate first (BC or federal). |
| Rake | 15% of every paid play; 85% goes to the pot. |
| Play price | $0.25 + 0.5% of the pot, capped at $5 (unchanged). |
| Deposits | Interac first, cards second. Minimum $5 Interac, $10 card. |
| Withdrawals | Interac e-Transfer, minimum $20, from winnings only. The house pays the fee. |
| Balances | Separate deposit balance (play only) and winnings balance (play or withdraw). |
| Pot seeding | $10 per pot for the first 4 weeks only (about $320 total). |
| Age | 19+ everywhere. |
| Limits | $250/week default deposit limit; lowering it is instant, raising it waits 24 h. Self-exclusion available. |

## 1. Where prize money is stored

**Bank: two separate accounts**
- **Player Funds account** (a trust account if the bank and the lawyer agree).
  Holds all deposits, winnings and pot money. The house never spends from it.
  Deposits settle into it; withdrawals are paid from it.
- **Operating account.** Company money: earned rake and the pot-seeding budget.

**Database: double-entry ledger in cents (1 token = 1¢)**

| Ledger account | Holds |
|---|---|
| `player:<id>:deposit` | Deposited money. Can only be spent on plays. |
| `player:<id>:winnings` | Prizes. Can be withdrawn or spent on plays. |
| `pot:<game>:<window>` | One game's pot in one window |
| `house:rake` | The 15% cut |
| `house:seed` | House money added to pots |
| `withdrawal:pending` | Withdrawals on their way out |

- Plays spend the deposit balance first, then winnings.
- **Daily reconciliation:** player balances + pots + pending withdrawals must equal
  the Player Funds bank balance. A mismatch freezes withdrawals and alerts.
- **Weekly rake sweep:** rake from closed windows moves to the operating account.

## 2. Rake

$1 play → 85¢ pot, 15¢ house. Payment fees come out of the rake: a $5 card deposit
costs about 45¢, leaving about 30¢ after $5 of plays, so Interac is shown first and
cards have a $10 minimum.

Free plays: one a day, eligible to win, add nothing to the pot. The lawyer should
confirm whether a free entry route helps the legal analysis.

## 3. Deposits

1. Before the first deposit: age 19+ confirmation, allowed province (IP must match),
   contest rules accepted.
2. Player pays on the provider's hosted page. Card numbers never touch our servers.
3. The provider's webhook confirms the payment; only then is the deposit balance
   credited. Webhooks are idempotent.
4. Chargeback → deposit reversed, account locked for review.

Providers: Stripe restricts skill gaming, so apply to two or three gaming-friendly
Canadian processors (Nuvei, Paysafe, Gigadat) and use whichever approves.

## 4. Payouts

1. Window closes → payout job credits the winner's **winnings** balance (internal).
2. Player requests a withdrawal (≥ $20, winnings only).
3. Checks: identity check (KYC) on first withdrawal (ID, 19+, allowed province);
   payout account in the same name; anti-cheat review of the winning run; 48-hour
   hold with manual replay review over $500 or on a first win.
4. Interac e-Transfer through the provider (~$1–2, house pays).
5. Ledger: winnings → pending → paid; a bounced transfer returns to winnings.

Unused deposits can be refunded to the original payment method on account closure.

## 5. Pot seeding

$10 per pot, first 4 weeks: 4 games × 2 windows/week × 4 weeks = $320. Each seed
moves operating → Player Funds before its window opens and is a ledger entry.
Afterwards, unplayed pots still carry over. Both numbers live in the config.

## 6. Steps

| Step | What | Who |
|---|---|---|
| 0. Legal and company | Incorporate. Lawyer's written opinion on the skill-contest setup, provinces, FINTRAC. Accountant on GST/HST and prize tax. | Owner |
| 1. Bank accounts | Operating + Player Funds. | Owner |
| 2. Finish the play-money app | Phases 2–6, ledger built to this design. | Claude |
| 3. Provider applications | 2–3 processors + an identity-check provider. | Owner (Claude drafts) |
| 4. Test-mode integration | Deposits, payouts, identity checks in test mode; reconciliation, review queue, audit log. **Go-ahead given 2026-12-09; deposits in test mode built (simulated provider + Stripe test). Still to do: identity checks, withdrawals, reconciliation, review queue.** | Claude |
| 5. Safety review | Ledger and permissions security review; responsible gaming; terms and rules. | Claude + outside review |
| 6. Soft launch | BC only, invite-only, low limits, seeded pots. | Both |
| 7. Expand | Cleared provinces, higher limits. | Both |
