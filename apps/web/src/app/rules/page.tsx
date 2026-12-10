import { ECONOMY } from "@/config/economy";
import { formatDollars } from "@/lib/format";

export const metadata = { title: "How it works · Money for Nothing" };

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export default function RulesPage() {
  const closes = ECONOMY.payoutCloses
    .map((c) => `${DAYS[c.weekday]} ${((c.hour + 11) % 12) + 1}:${String(c.minute).padStart(2, "0")} ${c.hour < 12 ? "AM" : "PM"}`)
    .join(" and ");
  return (
    <article className="mx-auto w-full max-w-3xl px-4 py-10 text-white/80 lg:px-8 [&_h2]:mt-8 [&_h2]:text-lg [&_h2]:font-bold [&_h2]:text-white [&_li]:mt-1 [&_ul]:list-disc [&_ul]:pl-5">
      <h1 className="text-3xl font-black text-white">How it works</h1>
      <p className="mt-3 rounded-lg bg-amber-400/10 p-3 text-sm text-amber-200 ring-1 ring-amber-400/30">
        Draft contest rules for the test build. These are not legal terms and have not been reviewed by a lawyer.
        Deposits are test-mode only and tokens have no cash value.
      </p>

      <h2>Windows and pots</h2>
      <ul>
        <li>Each game has its own pot. Windows close every {closes} (Pacific time).</li>
        <li>Everyone in a window plays the identical challenge (the same seed), so the result comes down to skill.</li>
        <li>
          When a window closes, the best verified score takes the whole pot. A tie goes to whoever got the score first.
          If nobody posts a valid run, the pot carries over to the next window.
        </li>
        <li>Prizes go to your winnings balance.</li>
      </ul>

      <h2>Plays</h2>
      <ul>
        <li>
          A play costs {formatDollars(ECONOMY.playPriceBaseTokens)} plus {ECONOMY.playPricePotPercent}% of the current pot,
          capped at {formatDollars(ECONOMY.playPriceCapTokens)}. {ECONOMY.potSharePercent}% goes to the pot and{" "}
          {ECONOMY.rakePercent}% to the house.
        </li>
        <li>One free play per day across all games. It can win but adds nothing to the pot.</li>
        <li>Finish and submit a play within {ECONOMY.playSubmitWindowMinutes} minutes of starting it.</li>
        <li>Plays spend your deposit balance first, then winnings.</li>
      </ul>

      <h2>Fair play</h2>
      <ul>
        <li>
          Your browser sends only your inputs. The server replays them with the same game engine, and that replay is
          your official score.
        </li>
        <li>
          Runs with impossible input rates, tampered logs, or more game time than real time since the start are
          rejected. Winning runs may be reviewed before cash-out.
        </li>
        <li>One account per person.</li>
      </ul>

      <h2>Deposits and limits</h2>
      <ul>
        <li>You must be {ECONOMY.minimumAge} or older and live in a province where deposits are allowed.</li>
        <li>
          Minimum deposit: {formatDollars(ECONOMY.minDepositInteracTokens)} by Interac,{" "}
          {formatDollars(ECONOMY.minDepositCardTokens)} by card.
        </li>
        <li>
          Default weekly deposit limit: {formatDollars(ECONOMY.weeklyDepositLimitTokens)}. Lowering it is instant; raising
          it takes {ECONOMY.depositLimitRaiseDelayHours} hours.
        </li>
        <li>A disputed payment reverses the deposit and locks the account for review.</li>
        <li>Cash-out isn&apos;t available yet. It needs identity verification and legal sign-off first.</li>
      </ul>
    </article>
  );
}
