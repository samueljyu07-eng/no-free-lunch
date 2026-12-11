import Link from "next/link";
import { LegalPage } from "@/components/LegalPage";
import { ECONOMY } from "@/config/economy";
import { LEGAL } from "@/config/legal";

export const metadata = { title: "Terms of service · Money for Nothing" };

export default function TermsPage() {
  return (
    <LegalPage title="Terms of service">
      <p>
        These terms are an agreement between you and {LEGAL.operator} (&ldquo;we&rdquo;, &ldquo;us&rdquo;), which runs
        Money for Nothing (the &ldquo;service&rdquo;). By creating an account or playing, you agree to these terms, the{" "}
        <Link href="/rules">contest rules</Link> and our <Link href="/privacy">privacy policy</Link>. If you don&apos;t
        agree, don&apos;t use the service.
      </p>

      <h2>1. Test mode</h2>
      <p>
        The service is in test mode. Tokens are play money: they have no cash value, can&apos;t be exchanged or cashed
        out, and pots are paid in tokens. Payments made through the wallet are test payments that don&apos;t move real
        money. We will ask you to accept updated terms before real money is ever involved.
      </p>

      <h2>2. Who can use the service</h2>
      <ul>
        <li>You must be {ECONOMY.minimumAge} or older.</li>
        <li>
          You must live in Canada, in a province or territory where the service is offered. It isn&apos;t offered in
          Quebec.
        </li>
        <li>One account per person. Don&apos;t share your account or play on someone else&apos;s.</li>
        <li>Give us accurate information, including your province and age.</li>
      </ul>

      <h2>3. Your account</h2>
      <p>
        You sign in with a link sent to your email, so keep your email account secure. You&apos;re responsible for what
        happens on your account. Tell us at {LEGAL.contactEmail} if you think someone else has used it.
      </p>

      <h2>4. Tokens, plays and pots</h2>
      <p>
        How plays are priced, how pots build up and how winners are chosen is set out in the{" "}
        <Link href="/rules">contest rules</Link>, which form part of these terms. Official scores are the ones our server
        computes by replaying your inputs. If a score shown in your browser differs, the server&apos;s score counts.
      </p>

      <h2>5. Fair play</h2>
      <p>You agree not to:</p>
      <ul>
        <li>use bots, scripts, macros or any tool that plays for you or changes the game;</li>
        <li>tamper with input logs, network traffic or the game code;</li>
        <li>open more than one account, or work with other players to share runs or split pots;</li>
        <li>exploit a bug instead of reporting it to us;</li>
        <li>interfere with the service or try to get at data that isn&apos;t yours.</li>
      </ul>
      <p>
        If we have reasonable grounds to believe you broke these rules, we may reject runs, withhold or reverse prizes,
        lock your account while we review it, or close it. We will tell you why unless the law or an investigation
        prevents it, and you can reply to {LEGAL.contactEmail} to challenge the decision.
      </p>

      <h2>6. Deposits (test mode)</h2>
      <p>
        Deposits are handled on the payment provider&apos;s own page; we never see your card number. A deposit is
        credited only once the provider confirms it. If a payment is disputed or charged back, we reverse the deposit
        and lock the account for review. Deposit minimums and weekly limits are in the{" "}
        <Link href="/rules">contest rules</Link>.
      </p>

      <h2>7. Closing your account</h2>
      <p>
        You can close your account at any time from <Link href="/account">your account page</Link>. Closing it is
        permanent: your token balance is forfeited (tokens have no cash value), your runs in windows that are still open
        are withdrawn, and we delete your sign-in details. We keep play, payment and ledger records as described in the{" "}
        <Link href="/privacy">privacy policy</Link>.
      </p>

      <h2>8. Outages and errors</h2>
      <p>
        We try to keep the service running but don&apos;t promise it will always be available or error-free. If an
        outage or a bug on our side affects a payout window, we may extend the window, void and replay it, or carry the
        pot over, and we will explain what we did. If we pay a pot to the wrong account by mistake, we may correct it.
      </p>

      <h2>9. Our liability</h2>
      <p>
        The service is provided as it is. To the extent the law allows, we aren&apos;t liable for indirect or
        consequential losses, and because tokens have no cash value in test mode, nothing in your account is a claim to
        money. Nothing in these terms limits rights you have under consumer protection law that can&apos;t be limited
        by agreement.
      </p>

      <h2>10. Changes</h2>
      <p>
        We may update these terms. If a change matters, we will tell you on the site or by email before it takes effect.
        Continuing to use the service after that means you accept the new terms.
      </p>

      <h2>11. Law and disputes</h2>
      <p>
        These terms are governed by the laws of {LEGAL.governingLaw}. Contact us first at {LEGAL.contactEmail} so we can
        try to sort out a problem; if that fails, the courts of British Columbia decide.
      </p>

      <h2>12. Contact</h2>
      <p>
        {LEGAL.operator}, {LEGAL.operatorAddress}. Email: {LEGAL.contactEmail}.
      </p>
    </LegalPage>
  );
}
