const minutesOf = (time: string) =>
  Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** Whether one visit fits between the two times. An end before the start is on the next day. */
export const fitsOneSlot = (time: {
  startsAt: string;
  endsAt: string;
  slotMinutes: number;
}): boolean =>
  (minutesOf(time.endsAt) - minutesOf(time.startsAt) + 1440) % 1440 >=
  time.slotMinutes;
