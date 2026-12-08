import { redirect } from 'next/navigation';
import { loginPath } from '../../lib/redirect-target';
import { currentUser } from '../../lib/supabase-server';
import DashboardClient from './dashboard-client';
import { isAdmin } from '../../lib/admin';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Asystent podróży' };
export default async function Dashboard() {
  const user = await currentUser();
  if (!user) redirect(loginPath('/dashboard'));
  return <DashboardClient account={user.account} isAdmin={isAdmin(user)} />;
}
