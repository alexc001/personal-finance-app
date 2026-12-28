/** Text the way pdf.js gives it back: one string per visual line. Modeled on common US statement layouts. */
export const CARD = `
Chase Freedom Unlimited
Manage your account online at chase.com
ACCOUNT SUMMARY
Account Number: XXXX XXXX XXXX 4417
Previous Balance $1,204.33
Payment, Credits -$1,204.33
Purchases +$612.48
Fees Charged +$0.00
Interest Charged +$0.00
New Balance $612.48
Opening/Closing Date 10/15/26 - 11/14/26
Credit Limit $8,500
Available Credit $7,887
Cash Access Line $1,700
PAYMENT INFORMATION
New Balance: $612.48
Minimum Payment Due: $40.00
Payment Due Date: 12/11/26
Late Payment Warning: If we do not receive your minimum payment by the date listed above, you may have to pay a late fee of up to $40.00
ACCOUNT ACTIVITY
Date of Transaction Merchant Name or Transaction Description $ Amount
PAYMENTS AND OTHER CREDITS
10/28 Payment Thank You-Mobile -1,204.33
PURCHASE
10/16 WHOLE FOODS MARKET #10234 SPRINGFIELD IL 86.12
10/19 SHELL OIL 57444 SPRINGFIELD IL 48.20
10/22 DOORDASH*CHIPOTLE SAN FRANCISCO CA 23.75
11/02 AMAZON MKTPL*2K4L8 Amzn.com/bill WA 129.99
11/09 NETFLIX.COM LOS GATOS CA 15.49
11/12 TRADER JOE S #523 SPRINGFIELD IL 308.93
Totals Year-to-Date
Total fees charged in 2026 $0.00
Total interest charged in 2026 $0.00
INTEREST CHARGES
Annual Percentage Rate (APR)
Purchases 20.49% (v)(d) $0.00
Cash Advances 29.99% (v)(d) $0.00
Balance Transfers 20.49% (v)(d) $0.00
`.trim().split('\n');

export const LOAN = `
Edfinancial Services
Federal Student Aid
Statement Date: November 3, 2026
Account Number: 0004-6618-2291
Total Amount Due $214.37
Due Date December 1, 2026
Loan Summary
Loan Disbursement Date Interest Rate Current Principal Outstanding Interest Payment Amount
1-01 DL Unsubsidized 08/22/2019 4.53% $3,412.08 $12.71 $41.20
1-02 DL Subsidized 08/22/2019 4.53% $3,500.00 $0.00 $38.70
Total Current Balance $24,149.65
Interest paid this period $83.12
`.trim().split('\n');

export const BANK = `
Bank of America
Your Adv Plus Banking
for October 15, 2026 to November 13, 2026
Account number: 4471 2289 0183
Beginning balance on October 15, 2026 $3,210.55
Deposits and other additions 4,900.00
Withdrawals and other subtractions -2,361.20
Checks -0.00
Service fees -0.00
Ending balance on November 13, 2026 $5,749.35
Annual Percentage Yield Earned this statement period: 0.01%
Deposits and other additions
Date Description Amount
10/24/26 ACME CORP DES:PAYROLL ID:XXXX 2,450.00
11/07/26 ACME CORP DES:PAYROLL ID:XXXX 2,450.00
Withdrawals and other subtractions
Date Description Amount
10/17/26 CITY ELECTRIC DES:BILLPAY -142.18
10/20/26 VERIZON WIRELESS DES:PAYMENTS -85.00
11/01/26 RENT PAYMENT ZELLE TO LANDLORD -1,950.00
11/05/26 GROCERY MART 0612 SPRINGFIELD IL -184.02
Monthly Maintenance Fee: Your $12.00 monthly maintenance fee was waived.
`.trim().split('\n');

export const INVEST = `
Fidelity Investments
INVESTMENT REPORT October 1, 2026 - October 31, 2026
ROTH IRA X12-345678
Account Value: $18,402.11
Beginning Account Value $17,950.40
Additions 583.33
Change in Investment Value -131.62
Ending Account Value $18,402.11
`.trim().split('\n');
