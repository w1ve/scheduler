import { Link } from '../router.jsx';
import LegalLayout from './LegalLayout.jsx';
import { GITHUB_URL, LICENSE_URL, SITE_NAME } from '../config.js';

export default function Privacy() {
  return (
    <LegalLayout titleKey="legal.privacy_title">
      <p>
        {SITE_NAME} is a free scheduling service for remote amateur radio stations, run by Downeast
        Skunkworks (Gerry Hull, W1VE). This policy explains what the service stores and why. We keep
        it short because we collect very little.
      </p>

      <h2>What we store</h2>
      <ul>
        <li>
          <strong>Club details:</strong> the club or station name, callsign, location, language, contact
          email address, the station information page and the club logo, if you upload one.
        </li>
        <li>
          <strong>People:</strong> for each person added to a club, their first and last name, callsign,
          email address and role (super administrator, administrator or operator), plus a salted hash of
          their password. We never store a password in readable form.
        </li>
        <li>
          <strong>Bookings:</strong> which radio was reserved, for which hours, by whom, and any special
          event description the person typed.
        </li>
        <li>
          <strong>Technical data:</strong> a session cookie, and short-lived records of the network
          address of recent sign-in and sign-up attempts, used only to limit abuse.
        </li>
      </ul>

      <h2>Why we store it</h2>
      <p>
        We store this data only to run the scheduler: to show who has booked which hour, to let people
        sign in, and to send the emails that belong to the service (welcome and sign-in links, temporary
        passwords, and notices when the schedule changes). Club administrators can see the names,
        callsigns and email addresses of the people in their own club. Other clubs cannot.
      </p>

      <h2>Who processes it</h2>
      <ul>
        <li>
          <strong>Cloudflare</strong> hosts the service and its database.
        </li>
        <li>
          <strong>Mailgun</strong> delivers the email the service sends.
        </li>
      </ul>
      <p>
        We do not run advertising, we do not use advertising or tracking cookies, and we do not sell,
        rent or share your data with anyone else.
      </p>

      <h2>Cookies</h2>
      <p>
        The service sets one cookie, a session cookie that keeps you signed in to your club&rsquo;s
        scheduler. It is not used for tracking. Your language choice is kept in your browser&rsquo;s
        local storage. The page loads fonts from Google Fonts.
      </p>

      <h2>Deleting data</h2>
      <p>
        The super administrator of a club can delete the scheduler at any time from the Administration
        tab. Deleting a club removes all of its data: club details, people, radios, bookings and logo.
        An administrator can also delete an individual person, which removes their bookings. Email
        already sent cannot be recalled.
      </p>
      <p>
        The operator of the service may also delete any scheduler, and all of its data, at any time and
        for any reason, as set out in the <Link href="/terms">Terms of Service</Link>. When that happens
        we keep only a short log entry: the club&rsquo;s callsign and name, the date, and the reason, if
        one was given.
      </p>

      <h2>Open source</h2>
      <p>
        The code is published under the{' '}
        <a href={LICENSE_URL} target="_blank" rel="noopener noreferrer">
          MIT License
        </a>
        . Clubs that prefer to keep their data entirely under their own control can host their own copy
        on their own Cloudflare account.
      </p>

      <h2>Changes and contact</h2>
      <p>
        We may update this policy as the service changes. To ask a question or request removal of your
        data, contact us through the{' '}
        <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer">
          GitHub project
        </a>
        . This policy is governed by the laws of the United States and the State of Maine.
      </p>
    </LegalLayout>
  );
}
