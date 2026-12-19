import { redirect } from 'next/navigation';

// The crew directory now lives in รับสมัคร › ทีมงานโปรดักชั่น.
export default function Crew() { redirect('/admin/line?tab=crew'); }
