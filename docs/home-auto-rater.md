# Home & Auto test quotes

**Get quote** in Quoter → Home & Auto prices the worksheet from a filed California rate book, in the browser,
with no carrier call. It is for practice and comparison; bind only from the carrier's own quote.

## Rate book loaded

Bristol West (Coast National Insurance Company) Personal Auto, the manual approved as CA file 23-763,
effective October 19, 2023 and in force through 2025. Source: the "current" manual inside SERFF
BRWS-134878085 (CA 26-486, CDI public-records copy PRA-2026-00949, physical pages 226-287). The pending
26-486 rates (requested June 30, 2026) are not used.

- `scripts/ratebooks/coast_national_ca.py` reads the tables out of `pdftotext -layout -f 226 -l 287` of that PDF
  and `app/lib/rate-books/coast-national-ca-tables.ts` is its output (driver class M0-M70/S0-S70, 2,179 ZIP
  frequency/severity bands, symbols, mileage, points, violation aging, driver-vehicle exposure, model years).
- `app/lib/rate-books/coast-national-ca.ts` holds base rates, limits, deductibles, discounts and fees typed from
  pp. 227 and 270-282, and follows the manual's Rate Order of Calculation (p. 226).

## What the form asks

Main form: what a carrier needs from the client plus what changes the rate-book price. **More details** holds what
Pacifica works out (model year and body type from the VIN, license state, 6-month term, today's start date) and what
is rarely needed. `app/lib/quote-automatic.ts` fills blanks; facts about the client are never filled.
`tests/quote-automatic.test.mjs` checks that every rating box changes the price.

National General's California Summit guide assigns 12,000 miles a year when the applicant gives no estimate, and can
ask for proof under 6,000. It lists no 12,001-mile minimum (read 2026-12-23; the guide may be older than its site).

## What is assumed

- A blank effective date means today and a blank term means 6 months. Blank violation points or vehicle use are
  priced as no points and pleasure / commute, and the quote says so.

- One driver, one vehicle, clean violation-aging rows, auto policy only, no anti-theft, mature-driver or
  non-owner discounts.
- Vehicle symbols come from the carrier's VIN service, which is not public. Blank symbols use liability 11 and
  physical damage 10, and the quote says so.
- The manual's model-year table stops at 2021; newer cars use the 2021 row (noted on the quote).
- Choices the program doesn't write (for example BI 500/500, $100 deductibles, $25 towing) show "Not offered".

## Other filings checked

`Downloads\ratebook files` also holds Integon Preferred Value (24-1139, approved 2025). Its manual and
rating sample are complete, but the ZIP → frequency/severity band table is not in that filing, so it can't
rate an address yet. Mercury (26-1598), CAIC auto (26-1599) and Integon National Summit (26-1481) are pending
filings; the CAIC homeowners filing (25-2014) is a separate homeowners manual. None are wired in.
