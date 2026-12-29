import { mailReady } from '../../server/mail.mjs';
import { signUpRule } from '../../server/store.mjs';
import { cookies } from 'next/headers';
import Account from './Account.jsx';

export default async function Login() {
  await cookies();
  return <Account mailReady={mailReady()} invited={signUpRule() === 'invited'} />;
}
