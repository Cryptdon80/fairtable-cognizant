import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const core = require("../core.js");
const sealApi = require("../api/_seal.js");
const mandateHandler = require("../api/mandate.js");
const negotiateHandler = require("../api/negotiate.js");

const brief = { title:"Five clips", deliverableCount:5, deliverable:"short clips", format:"Vertical 9:16",
  captions:true, deadlineDays:3, revisions:1, usageDays:30, usageType:"Paid social",
  exclusivityDays:14, sourceFilesRequired:true, feedbackDays:2, cancellationRequired:true };
const offer = { creatorName:"Sample creator", service:"Clips", deliverableCount:5, format:"Vertical 9:16",
  captions:true, deliveryDays:3, revisions:1, usageDays:30, usageType:"Paid social",
  exclusivityDays:14, sourceFilesIncluded:true, feedbackDays:2,
  cancellationTerms:"Cancel before work starts.", milestones:[{label:"Approval",percent:40},{label:"Delivery",percent:60}],
  evidence:[{claim:"Portfolio",label:"linked",url:"https://example.com/p",sourceType:"sample",ownership:"unverified"}] };

function mockRes(){ return { statusCode:0, body:null, headers:{},
  setHeader(k,v){this.headers[k]=v;}, status(c){this.statusCode=c;return this;},
  json(b){this.body=b;return this;} }; }

test("five judge scenarios: deal, no deal, missing, privacy, peer consent", () => {
  let run = core.runNegotiation(core.createNegotiationState(), brief, offer, {buyerMax:180000,sellerMin:120000});
  assert.equal(run.result.outcome,"deal"); assert.equal(run.result.offer,150000);
  run = core.runNegotiation(core.createNegotiationState(), brief, offer, {buyerMax:90000,sellerMin:120000});
  assert.equal(run.result.outcome,"no-deal");
  assert.ok(!JSON.stringify(run).includes("90000"));
  const missing = {...offer, usageDays:null, usageType:"", revisions:null};
  run = core.runNegotiation(core.createNegotiationState(), brief, missing, {buyerMax:180000,sellerMin:120000});
  assert.equal(run.result.outcome,"blocked");
  const consent = core.createConsent([], new Date(Date.now()+60000).toISOString());
  assert.equal(core.createPeerRequest(brief, consent).ok,false);
  const granted = core.createConsent(["share-public-terms"], new Date(Date.now()+60000).toISOString());
  const req = core.createPeerRequest(brief, granted);
  assert.equal(req.ok,true); assert.ok(!JSON.stringify(req).includes("buyerMax"));
  assert.equal(core.validatePeerResponse({protocol:"fairtable-peer-v1",type:"public-offer",offer}).ok,true);
  assert.equal(core.validatePeerResponse({protocol:"fairtable-peer-v1",type:"public-offer",offer:{...offer,sellerMin:1}}).ok,false);
});

test("sealed mandate tokens never contain the figure and reject wrong side", () => {
  const token = sealApi.seal("brand", 180000);
  assert.ok(!token.includes("180000"));
  assert.equal(sealApi.unseal(token,"brand"),180000);
  assert.throws(()=>sealApi.unseal(token,"creator"));
});

test("server arbiter seals then negotiates without returning mandates", async () => {
  const req = (body)=>({method:"POST",headers:{},body,socket:{remoteAddress:"test-"+Math.random()}});
  let res = mockRes(); await mandateHandler(req({side:"brand",amount:180000}),res);
  assert.equal(res.statusCode,200); const brandToken=res.body.token;
  res = mockRes(); await mandateHandler(req({side:"creator",amount:120000}),res);
  const creatorToken=res.body.token;
  res = mockRes(); await negotiateHandler(req({brandToken,creatorToken,brief,offer,negotiation:core.createNegotiationState()}),res);
  assert.equal(res.statusCode,200); assert.equal(res.body.result.offer,150000);
  assert.ok(!JSON.stringify(res.body).includes("180000"));
  assert.ok(!JSON.stringify(res.body).includes("120000"));
});

test("audit detailed verify, tamper detection and receipt", () => {
  let log=[]; log=core.appendAudit(log,{at:"2026-12-23T00:00:00Z",type:"brief",summary:"Brief read"});
  log=core.appendAudit(log,{at:"2026-12-23T00:01:00Z",type:"arbiter",summary:"Offer returned"});
  assert.equal(core.verifyAuditDetailed(log).ok,true);
  const tampered=JSON.parse(JSON.stringify(log)); tampered[0].summary="Changed";
  assert.equal(core.verifyAuditDetailed(tampered).ok,false);
  const built=core.buildDealSheet(brief,offer,{outcome:"deal",offer:150000,currency:"NGN"},1);
  const receipt=core.buildReceipt(built.sheet,log,{brand:core.mandateCommitmentFull("brand",180000,"test-salt"),creator:core.mandateCommitmentFull("creator",120000,"test-salt")}, "2026-12-23T00:02:00Z");
  assert.equal(core.verifyReceipt(receipt).ok,true);
  const bad=JSON.parse(JSON.stringify(receipt)); bad.sheet.price=1;
  assert.equal(core.verifyReceipt(bad).ok,false);
});

test("evidence set duplicates and provenance, simulator and explainer", () => {
  const assessed=core.assessEvidenceSet([offer.evidence[0],offer.evidence[0],
    {claim:"Real",label:"verified",url:"https://creator.example.org/work",sourceType:"portfolio",ownership:"verified",checkedAt:"2026-12-20"}],
    "2026-12-23T00:00:00Z");
  assert.equal(assessed.duplicates,1); assert.equal(assessed.verified,1);
  assert.ok(assessed.rows[2].detail.includes("creator.example.org"));
  const sim=core.valuationSimulator(brief,{deliverableCount:4,usageDays:15,revisions:1,exclusivityDays:0});
  assert.ok(sim.factor<1); assert.ok(sim.basis.includes("never a mandate"));
  assert.ok(core.explainArbiter().formula.includes("midpoint"));
});
