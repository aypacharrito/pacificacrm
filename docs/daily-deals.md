# Daily deals in Arbitrage

The first tab under Arbitrage shows up to two California properties per Pacific day. The daily limit is a member preference. Selecting one, passing a property or saving it for research updates the queue. Unsaved candidates can recur when supply is thin. A source outage, unreadable PDF or absence of candidates is not evidence of a quiet market.

## Sources and scheduling

The hourly worker calls `/api/cron/property-feed` with the existing CRON_SECRET. During the 8 AM Pacific hour the handler caches the [Central District of California bankruptcy sale index](https://www.cacb.uscourts.gov/notice-of-sales). Opening the desk also checks the cache, including a separate early window before 8. A mounted desk refreshes at the day boundary and 8 AM. A scheduled refresh requires the host to run this worker or invoke the authenticated route hourly. Without a host schedule, opening the desk is sufficient. Refresh reuses that day's cache. A failed index fetch is cached for 15 minutes.

The browser examines the first page of up to eight recent future-dated real property notices through the existing scanner worker. It looks for an explicit residential description and California address. Scans without extractable text, different wording, land and partial interests may be missed. Only allowlisted notice files from the current court index pass the proxy. Do not treat the date as a bid deadline. The court identifies it as a sale date or last objection date. Proposed prices can change. Verify terms in the linked notice, including overbids, eligibility and whether the property is still available. No owner or borrower contact data is imported.

Optional broader coverage uses the [RentCast active sale endpoint](https://developers.rentcast.io/reference/sale-listings). It is off by default. Only on a separately authorized subscription and workspace, set both server secrets PACIFICA_RENTCAST_KEY and PACIFICA_RENTCAST_WORKSPACE. One attempted fetch per day after 8 AM requires working Redis. The query requests up to 50 active California single-family listings from the past week. This is a sample. Verify the provider license and fees before enabling. No AI provider or broker credentials are needed for the public workflow.

## Reviewing a deal

1. Open a candidate or add your own property. Saving a daily candidate defaults the follow-up to today. Pass keeps it in the archive.
2. Check the source, closed comparable sales and complete costs. The resale model shows break-even, a lower exit price and the two net targets. Targets are hypothetical.
3. The investor directory links to published criteria from [Urban Street Ventures](https://urbansv.com/about-us/), [Dottco](https://dottcohomes.com/acquisitions) and [Assemble Capital](https://assemble.capital/submit-a-deal.html). Region suggestions are coarse. A public listing never counts as permission or a commitment. Save an investor with ZIP codes, type, maximum price, approved channel and verification expiry. Uncheck permission to pause matching.
4. Confirm applicable title, contract, licensing and resale requirements with a qualified professional. Buyer review and escrow require a matching investor and current checks. A private draft appears only during these stages. Pacifica does not send messages, submit bids, make calls or move funds. Record outcomes and the next follow-up on the property.
5. Record a closing from a settlement statement. For a resale, include the acquisition price in total costs. For a fee, use only actual fees received less associated costs. The meter sums recorded proceeds less actual costs by Pacific settlement date, including losses. The ledger is self-reported and does not reconcile bank transactions.

The desk uses encrypted, versioned records per member and workspace, separate from the paper lab. The most recent 20 activity summaries per deal are kept. Use references instead of uploading contracts, financial documents or third-party personal details. Public source documents are processed locally in the browser. The property workflow does not schedule chat jobs.
