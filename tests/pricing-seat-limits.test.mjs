import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {pacificaPlans,planSeatLimit,planAmountInCents,planFromMonthlyAmount} from "../app/lib/plans.ts";

test("Public plan amounts and seat tiers",()=>{
  assert.deepEqual(Object.values(pacificaPlans).map(p=>[p.monthlyPrice,p.seatLimit]),[[79,1],[299,5],[499,10]]);
  assert.equal(planAmountInCents("agency"),49900);
  assert.equal(planSeatLimit("team"),5);
});
test("Agency contact CTA is present without unlimited-user marketing",()=>{
  const text=readFileSync(new URL("../app/landing/LandingClient.tsx",import.meta.url),"utf8");
  assert.match(text,/Need more than 10 users/);
  assert.match(text,/Contact us for more/);
  assert.doesNotMatch(text,/Unlimited users/);
});
test("Member creation and reactivation both check capacity",()=>{
  const text=readFileSync(new URL("../app/api/team/members/route.ts",import.meta.url),"utf8");
  assert.ok(text.includes("if(!replacing?.active)"));
  assert.ok(text.includes("if(active&&!member.active)"));
});
test("Teammate numbers follow seats: bought after the seat check, returned as spares when a seat frees up",()=>{
  const text=readFileSync(new URL("../app/api/team/members/route.ts",import.meta.url),"utf8");
  assert.ok(text.indexOf("seatCapacityError(access.userId,roster)")<text.indexOf("await giveTeammateNumber(access.userId,member)"),"a number is only bought once the seat is allowed");
  assert.match(text,/retireMemberLine\(access\.userId,member\.userId\)/);
  assert.match(text,/Upgrade in Settings → Plans & Billing/);
});
test("Subscriptions at old and new prices map to the right plan",()=>{
  assert.equal(planFromMonthlyAmount(2500),"solo");
  assert.equal(planFromMonthlyAmount(10000),"team");
  assert.equal(planFromMonthlyAmount(20000),"agency");
  assert.equal(planFromMonthlyAmount(7900),"solo");
  assert.equal(planFromMonthlyAmount(29900),"team");
  assert.equal(planFromMonthlyAmount(49900),"agency");
  assert.equal(planFromMonthlyAmount(1234),null);
  assert.equal(planFromMonthlyAmount(null),null);
});
