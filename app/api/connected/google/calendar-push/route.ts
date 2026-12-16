import {calendarPush} from '../../../../lib/connected/calendar-push';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  return calendarPush(request);
}
