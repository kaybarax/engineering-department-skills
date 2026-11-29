# Groth16 setup

The setup is the security of the system: anyone who knows all contributions can forge proofs. One honest contributor who destroys their secret is enough, so the contributors must be independent.

Commands below were run end to end with snarkjs 0.7.6 on a toy circuit (2026-11-29).

## Phase 1 (universal)

Use a public, final `.ptau` from a large ceremony with enough powers for the circuit. Take the link and the blake2b hash from the snarkjs README, compare the hash, and verify the transcript. Do not make your own phase 1 for production.

```bash
npx snarkjs powersoftau verify pot_final.ptau
```

## Phase 2 (per circuit; repeat after any circuit change)

```bash
circom circuit.circom --r1cs --wasm --sym -o build
npx snarkjs groth16 setup build/circuit.r1cs pot_final.ptau c0.zkey
npx snarkjs zkey contribute c0.zkey c1.zkey --name="contributor 1"     # each contributor, own machine, typed entropy
npx snarkjs zkey contribute c1.zkey c2.zkey --name="contributor 2"
npx snarkjs zkey beacon c2.zkey final.zkey <beacon-hex> 10 -n="final beacon"
npx snarkjs zkey verify build/circuit.r1cs pot_final.ptau final.zkey    # must print ZKey Ok!
npx snarkjs zkey export verificationkey final.zkey vk.json
npx snarkjs zkey export solidityverifier final.zkey Verifier.sol
```

Rules:

- At least three contributors from different organisations for real value. The agent may coordinate and verify but **does not contribute and does not see entropy**. Never pass `-e` on a command line: it lands in shell history.
- Announce the beacon source and block or round **before** the last contribution. The value must be public and unpredictable at that time.
- Publish each contribution hash, signed by its contributor. Publish the r1cs, the ptau hash, every zkey and the transcript.
- Someone outside the team runs `zkey verify` and rebuilds the r1cs from source.

## Checks that must fail

```bash
npx snarkjs groth16 verify vk.json changed-public.json proof.json      # exit 1: Invalid proof
npx snarkjs zkey verify build/circuit.r1cs other.ptau final.zkey       # exit 1
```

Groth16 proofs are malleable: never use the proof bytes as a unique id. Use the nullifier. The generated verifier takes public signals in circuit order; signals must be below the field, and the gate checks that.
