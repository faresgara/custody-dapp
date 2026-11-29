import { expect } from "chai";
import { network } from "hardhat";

/**
 * End-to-end scenario (cahier des charges, section 13), played with 5 different accounts,
 * the way the front-end will use the contract: ethers.js v6, events and custom errors.
 * Run with `npx hardhat test mocha`.
 */
const { ethers, networkHelpers } = await network.create();

// ActionType enum values, as in the contract.
const ActionType = { ImageCopied: 0, AnalysisStarted: 1, ReportAttached: 2, Note: 3 } as const;
// Status enum values, as in the contract.
const Status = { Active: 0n, PendingTransfer: 1n, Admitted: 2n, Rejected: 3n } as const;

// Stand-ins for the real files. The browser will hash the actual file bytes the same way.
const diskImage = ethers.toUtf8Bytes("disk-image.dd: raw sectors of the seized laptop SSD");
const report = ethers.toUtf8Bytes("Forensic analysis report v1");

async function deployFixture() {
  const [admin, investigator, analyst, judge, outsider] = await ethers.getSigners();
  const custody = await ethers.deployContract("EvidenceCustody");

  await custody.grantRole(await custody.INVESTIGATOR_ROLE(), investigator.address);
  await custody.grantRole(await custody.ANALYST_ROLE(), analyst.address);
  await custody.grantRole(await custody.JUDGE_ROLE(), judge.address);

  return { custody, admin, investigator, analyst, judge, outsider };
}

/** Deploys, then registers one evidence item in CASE-2026-001. */
async function registeredFixture() {
  const f = await deployFixture();
  await f.custody.connect(f.investigator).openCase("CASE-2026-001");
  await f.custody.connect(f.investigator).registerEvidence(1n, ethers.sha256(diskImage), "Laptop SSD image, 256 GB");
  return f;
}

describe("EvidenceCustody: end-to-end demo scenario", function () {
  it("runs the full section 13 scenario with one transaction per actor", async function () {
    const { custody, admin, investigator, analyst, judge, outsider } = await networkHelpers.loadFixture(deployFixture);
    const imageHash = ethers.sha256(diskImage);
    const reportHash = ethers.sha256(report);

    // 1. Admin granted the roles in the fixture: check them like the front-end does (hasRole).
    expect(await custody.hasRole(await custody.INVESTIGATOR_ROLE(), investigator.address)).to.equal(true);
    expect(await custody.hasRole(await custody.ANALYST_ROLE(), analyst.address)).to.equal(true);
    expect(await custody.hasRole(await custody.JUDGE_ROLE(), judge.address)).to.equal(true);
    expect(await custody.hasOperationalRole(admin.address)).to.equal(false);

    // 2. Investigator opens the case and registers the disk image.
    await expect(custody.connect(investigator).openCase("CASE-2026-001"))
      .to.emit(custody, "CaseOpened")
      .withArgs(1n, investigator.address, "CASE-2026-001", await networkHelpers.time.latest() + 1);
    await expect(custody.connect(investigator).registerEvidence(1n, imageHash, "Laptop SSD image, 256 GB"))
      .to.emit(custody, "EvidenceRegistered");
    expect(await custody.evidenceIdByHash(imageHash)).to.equal(1n);

    // 3. Investigator requests a transfer to the analyst; the analyst finds it in the Inbox and accepts.
    await custody.connect(investigator).requestTransfer(1n, analyst.address, "Sent to lab for analysis");
    const inbox = await custody.queryFilter(custody.filters.TransferRequested(undefined, undefined, analyst.address));
    expect(inbox).to.have.length(1);
    expect(inbox[0].args.evidenceId).to.equal(1n);
    await expect(custody.connect(analyst).acceptTransfer(1n))
      .to.emit(custody, "TransferAccepted")
      .withArgs(1n, 1n, analyst.address, investigator.address, await networkHelpers.time.latest() + 1);

    // 4. Analyst logs the copy and attaches the report hash.
    await custody.connect(analyst).logAction(1n, ActionType.ImageCopied, ethers.ZeroHash, "Working copy made");
    await expect(custody.connect(analyst).logAction(1n, ActionType.ReportAttached, reportHash, "Final report v1"))
      .to.emit(custody, "ActionLogged");

    // 5. Analyst transfers to the judge; the judge accepts.
    await custody.connect(analyst).requestTransfer(1n, judge.address, "Analysis complete");
    await custody.connect(judge).acceptTransfer(1n);

    // 6. Anyone (an outsider with no role, read-only) verifies the original file: match.
    expect(await custody.connect(outsider).verifyEvidence(1n, imageHash)).to.equal(true);

    // 7. One byte of the file is changed: verification fails.
    const tampered = new Uint8Array(diskImage);
    tampered[10] ^= 0x01;
    expect(await custody.connect(outsider).verifyEvidence(1n, ethers.sha256(tampered))).to.equal(false);

    // 8. Judge admits the original evidence and closes the case.
    await expect(custody.connect(judge).admitEvidence(1n, "Chain of custody complete")).to.emit(custody, "EvidenceAdmitted");
    await expect(custody.connect(judge).closeCase(1n)).to.emit(custody, "CaseClosed");

    const ev = await custody.getEvidence(1n);
    expect(ev.status).to.equal(Status.Admitted);
    expect(ev.custodian).to.equal(judge.address);
    expect((await custody.getCase(1n)).closed).to.equal(true);
  });

  it("rebuilds the custody timeline from events, in order", async function () {
    const { custody, investigator, analyst, judge } = await networkHelpers.loadFixture(registeredFixture);

    await custody.connect(investigator).requestTransfer(1n, analyst.address, "Sent to lab");
    await custody.connect(analyst).acceptTransfer(1n);
    await custody.connect(analyst).logAction(1n, ActionType.AnalysisStarted, ethers.ZeroHash, "Analysis started");
    await custody.connect(analyst).requestTransfer(1n, judge.address, "Analysis complete");
    await custody.connect(judge).acceptTransfer(1n);
    await custody.connect(judge).admitEvidence(1n, "Chain of custody complete");

    // Same approach as the Evidence detail page: one query per event type, merged and sorted.
    const f = custody.filters;
    const logs = (
      await Promise.all([
        custody.queryFilter(f.EvidenceRegistered(1n)),
        custody.queryFilter(f.TransferRequested(1n)),
        custody.queryFilter(f.TransferCancelled(1n)),
        custody.queryFilter(f.TransferAccepted(1n)),
        custody.queryFilter(f.ActionLogged(1n)),
        custody.queryFilter(f.EvidenceAdmitted(1n)),
        custody.queryFilter(f.EvidenceRejected(1n)),
      ])
    )
      .flat()
      .sort((a, b) => a.blockNumber - b.blockNumber || a.index - b.index);

    expect(logs.map((l) => l.eventName)).to.deep.equal([
      "EvidenceRegistered",
      "TransferRequested",
      "TransferAccepted",
      "ActionLogged",
      "TransferRequested",
      "TransferAccepted",
      "EvidenceAdmitted",
    ]);
    // Every entry carries a transaction hash: the front-end links it to Etherscan.
    for (const l of logs) expect(l.transactionHash).to.match(/^0x[0-9a-f]{64}$/);
  });

  it("returns custom errors the front-end can translate", async function () {
    const { custody, investigator, analyst, judge, outsider } = await networkHelpers.loadFixture(registeredFixture);

    await expect(custody.connect(analyst).requestTransfer(1n, judge.address, "not mine"))
      .to.be.revertedWithCustomError(custody, "NotCustodian");
    await expect(custody.connect(investigator).requestTransfer(1n, outsider.address, "no role"))
      .to.be.revertedWithCustomError(custody, "ReceiverLacksRole");
    await expect(custody.connect(investigator).registerEvidence(1n, ethers.sha256(diskImage), "again"))
      .to.be.revertedWithCustomError(custody, "DuplicateHash");
    await expect(custody.connect(outsider).openCase("CASE-X"))
      .to.be.revertedWithCustomError(custody, "AccessControlUnauthorizedAccount")
      .withArgs(outsider.address, await custody.INVESTIGATOR_ROLE());
    await expect(custody.connect(investigator).openCase("x".repeat(33)))
      .to.be.revertedWithCustomError(custody, "StringTooLong")
      .withArgs(32n);
  });

  it("blocks writes but keeps reads while paused", async function () {
    const { custody, admin, investigator, analyst } = await networkHelpers.loadFixture(registeredFixture);

    await expect(custody.connect(admin).pause()).to.emit(custody, "Paused").withArgs(admin.address);
    await expect(custody.connect(investigator).requestTransfer(1n, analyst.address, "while paused"))
      .to.be.revertedWithCustomError(custody, "EnforcedPause");
    expect(await custody.verifyEvidence(1n, ethers.sha256(diskImage))).to.equal(true);

    await custody.connect(admin).unpause();
    await expect(custody.connect(investigator).requestTransfer(1n, analyst.address, "after unpause"))
      .to.emit(custody, "TransferRequested");
  });
});
