import type { Metadata } from 'next';
import { RecoverForm } from './recover-form';

export const metadata: Metadata = {
  title: 'Recover Vault · Stackly',
};

export default function RecoverPage() {
  return <RecoverForm />;
}
