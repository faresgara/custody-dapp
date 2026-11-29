import { expect } from "chai";
import { network } from "hardhat";

const { ethers } = await network.create();

describe("EvidenceCustody (TypeScript)", function () {
  it("grants DEFAULT_ADMIN_ROLE to the deployer", async function () {
    const [admin] = await ethers.getSigners();
    const custody = await ethers.deployContract("EvidenceCustody");

    expect(await custody.hasRole(await custody.DEFAULT_ADMIN_ROLE(), admin.address)).to.equal(true);
  });
});
