pragma circom 2.0.0;

// Real SHA3-256 gadget (#864): Keccak-f[1600] via circomlib.
// Serializes each BN254 field element to 254 bits LE, zero-pads to 256,
// feeds a 512-bit block to Keccak(512,256), packs lower 254 output bits
// back to a field element.
include "node_modules/circomlib/circuits/bitify.circom";
include "node_modules/circomlib/circuits/keccak.circom";

template Sha3Hasher() {
    signal input in[2];
    signal output out;

    component bitsL = Num2Bits(254);
    component bitsR = Num2Bits(254);
    bitsL.in <== in[0];
    bitsR.in <== in[1];

    component keccak = Keccak(512, 256);
    for (var i = 0; i < 254; i++) {
        keccak.in[i]       <== bitsL.out[i];
        keccak.in[256 + i] <== bitsR.out[i];
    }
    keccak.in[254] <== 0;
    keccak.in[255] <== 0;
    keccak.in[510] <== 0;
    keccak.in[511] <== 0;

    component pack = Bits2Num(254);
    for (var i = 0; i < 254; i++) {
        pack.in[i] <== keccak.out[i];
    }
    // High bits of 256-bit output must be zero (BN254 field constraint)
    keccak.out[254] * (keccak.out[254] - 1) === 0;
    keccak.out[255] * (keccak.out[255] - 1) === 0;
    out <== pack.out;
}
