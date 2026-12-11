import Link from "next/link";
import { LegalPage } from "@/components/LegalPage";
import { ECONOMY } from "@/config/economy";
import { formatDollars } from "@/lib/format";

export const metadata = { title: "Contest rules · Money for Nothing" };

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export default function RulesPage() {
  const closes = ECONOMY.payoutCloses
    .map((c) => `${DAYS[c.weekday]} ${((c.hour + 11) % 12) + 1}:${String(c.minute).padStart(2, "0")} ${c.hour < 12 ? "AM" : "PM"}`)
    .join(" and ");
  return (
    <LegalPage title="Contest rules">
      <p>
        These rules are part of the <Link href="/terms">terms of service</Link>. They cover how plays, pots and payouts
        work.
      </p>

      <h2>Who can enter</h2>
      <ul>
        <li>
          Anyone {ECONOMY.minimumAge} or older with an account who lives in a Canadian province or territory where the
          service is offered (not Quebec).
        </li>
        <li>One account per person.</li>
      </ul>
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
        <li>Sharing accounts, playing for someone else, or splitting pots with other players isn&apos;t allowed.</li>
      </ul>

      <h2>Reviews, cheating and disputes</h2>
      <ul>
        <li>
          If a winning run is found to break these rules, the prize is reversed and goes to the next-best valid run in
          that window, or carries over if there isn&apos;t one.
        </li>
        <li>
          If you think a run of yours was wrongly rejected or a pot was paid wrongly, email us within 14 days of the
          window closing. Rejected runs are kept so they can be replayed and checked.
        </li>
        <li>Our decision after a review is final, subject to your rights under the law.</li>
      </ul>

      <h2>Outages</h2>
      <ul>
        <li>
          If the service is down for a meaningful part of a window, we may extend the window, void and replay it, or
          carry the pot over. Plays charged during an outage that couldn&apos;t be submitted are refunded.
        </li>
      </ul>

      <h2>Closed accounts</h2>
      <ul>
        <li>
          Closing your account withdraws your runs from windows that are still open, so they can&apos;t win. Results of
          windows that already closed stand.
        </li>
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
    </LegalPage>
  );
}
