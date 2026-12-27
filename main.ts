/**
 * Last-Line Deduper - keeps last occurrence of each distinct line
 * 
 * Algorithm: Walk raw bytes backwards. First time a line is met = its last occurrence.
 * Uses custom open-addressing hash table with two independent 32-bit hashes.
 * Lines are copied backwards in-place to eliminate duplicates.
 * 
 * Run: node main.ts
 * Reads: /input/<id>.in
 * Writes: /output/<id>.out
 */

import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';

// ============================================================
// Find the input file (*.in) in /input directory
// ============================================================
function findInputFile(): string {
    const files = readdirSync('/input');
    const inFiles = files.filter(f => f.endsWith('.in'));
    if (inFiles.length !== 1) {
        throw new Error(`Expected exactly 1 .in file, found ${inFiles.length}`);
    }
    return inFiles[0].replace('.in', '');
}

// ============================================================
// Estimate line count by counting LF in 3 windows
// ============================================================
function estimateLineCount(data: Uint8Array): number {
    const len = data.length;
    
    // Empty or tiny file
    if (len <= 12288) {
        return Math.max(1, len);
    }
    
    // Count LFs in three 4096-byte windows
    const W = 4096;
    let lfCount = 0;
    
    // Start window
    for (let i = 0; i < W; i++) {
        if (data[i] === 0x0A) lfCount++;
    }
    
    // Middle window
    const midStart = (len >> 1) - (W >> 1);
    for (let i = 0; i < W; i++) {
        if (data[midStart + i] === 0x0A) lfCount++;
    }
    
    // End window
    const endStart = len - W;
    for (let i = 0; i < W; i++) {
        if (data[endStart + i] === 0x0A) lfCount++;
    }
    
    // Extrapolate
    return Math.max(1, Math.ceil((lfCount * len) / (W * 3)));
}

// ============================================================
// Next power of 2 >= n, minimum 1024
// ============================================================
function nextPowerOfTwo(n: number): number {
    let cap = 1024;
    while (cap < n) cap <<= 1;
    return cap;
}

// ============================================================
// Hash table: Int32Array of cap*2 slots
// Slot i: hash1 at 2i, hash2 at 2i+1
// hash1 == 0 means empty slot
// ============================================================
class HashTable {
    private tab: Int32Array;
    private cap: number;
    private size: number;
    
    constructor(initialCap: number) {
        this.cap = nextPowerOfTwo(Math.max(1024, initialCap));
        this.tab = new Int32Array(this.cap * 2);
        this.size = 0;
    }
    
    // Linear probe search
    contains(h1: number, h2: number): boolean {
        let idx = h1 & (this.cap - 1);
        
        while (true) {
            const slotH1 = this.tab[idx * 2];
            
            if (slotH1 === 0) {
                return false;  // Empty slot = new line
            }
            
            if (slotH1 === h1 && this.tab[idx * 2 + 1] === h2) {
                return true;   // Found = duplicate
            }
            
            idx = (idx + 1) & (this.cap - 1);
        }
    }
    
    // Insert hash pair into first empty slot
    insert(h1: number, h2: number): void {
        let idx = h1 & (this.cap - 1);
        
        while (this.tab[idx * 2] !== 0) {
            idx = (idx + 1) & (this.cap - 1);
        }
        
        this.tab[idx * 2] = h1;
        this.tab[idx * 2 + 1] = h2;
        this.size++;
    }
    
    // Auto-grow and rehash when load factor hits 70%
    private shouldGrow(): boolean {
        return this.size >= (this.cap * 7 / 10);
    }
    
    grow(): void {
        const oldTab = this.tab;
        const oldCap = this.cap;
        
        this.cap <<= 1;
        this.tab = new Int32Array(this.cap * 2);
        this.size = 0;
        
        // Rehash all entries
        for (let i = 0; i < oldCap; i++) {
            const h1 = oldTab[i * 2];
            if (h1 !== 0) {
                this.insert(h1, oldTab[i * 2 + 1]);
            }
        }
    }
    
    insertWithGrow(h1: number, h2: number): void {
        if (this.shouldGrow()) this.grow();
        this.insert(h1, h2);
    }
}

// ============================================================
// Main processing: backward scan with combined find/hash
// ============================================================
function processFile(inputId: string): void {
    const inputPath = `/input/${inputId}.in`;
    const outputPath = `/output/${inputId}.out`;
    
    // Read entire input file
    const fileBuffer = readFileSync(inputPath);
    const len = fileBuffer.length;
    
    // Work on Uint8Array view (no copy)
    const data = new Uint8Array(fileBuffer.buffer, fileBuffer.byteOffset, len);
    
    // Empty file
    if (len === 0) {
        mkdirSync('/output', { recursive: true });
        writeFileSync(outputPath, '');
        return;
    }
    
    // Find last LF position
    let lastLF = len - 1;
    while (lastLF >= 0 && data[lastLF] !== 0x0A) {
        lastLF--;
    }
    
    // No LF at all: single line without trailing LF
    if (lastLF < 0) {
        // Compute hashes for entire file
        let h1 = 0x811c9dc5 | 0;
        let h2 = 0x9e3779b9 | 0;
        for (let i = 0; i < len; i++) {
            h1 = Math.imul(h1 ^ data[i], 16777619);
            h2 = Math.imul(h2 ^ data[i], 0x85ebca6b);
        }
        h1 = (h1 ^ len) | 0;
        if (h1 === 0) h1 = 1;
        h2 = (h2 ^ Math.imul(len, 0x27d4eb2f)) | 0;
        h2 ^= h2 >>> 13;
        
        const ht = new HashTable(1);
        ht.insertWithGrow(h1, h2);
        
        mkdirSync('/output', { recursive: true });
        writeFileSync(outputPath, Buffer.from(data.subarray(0, len)));
        return;
    }
    
    // Create hash table
    const estLines = estimateLineCount(data);
    const ht = new HashTable(estLines);
    
    // Cursor tracks where to write next kept line
    let cursor = len;
    
    // Process lines backward starting from the final LF
    let end = lastLF;  // Position of LF ending current line
    
    while (end >= 0) {
        // Scan backward to find line start AND compute hashes in ONE pass
        let start = end - 1;
        let h1 = 0x811c9dc5 | 0;
        let h2 = 0x9e3779b9 | 0;
        
        // Scan bytes backwards while computing hashes
        while (start >= 0 && data[start] !== 0x0A) {
            const c = data[start];
            h1 = Math.imul(h1 ^ c, 16777619);
            h2 = Math.imul(h2 ^ c, 0x85ebca6b);
            start--;
        }
        start++;  // Line starts after LF (or at 0)
        
        const lineLen = end - start;
        
        // Mix in length
        h1 = (h1 ^ lineLen) | 0;
        if (h1 === 0) h1 = 1;  // Reserve 0 as empty marker
        
        h2 = (h2 ^ Math.imul(lineLen, 0x27d4eb2f)) | 0;
        h2 ^= h2 >>> 13;
        
        // Check if duplicate
        if (!ht.contains(h1, h2)) {
            // New line - copy backwards to output area
            const dest = cursor - lineLen - 1;  // -1 for trailing LF
            
            if (dest !== start) {
                // Backward copy: dest >= start guaranteed
                for (let i = lineLen - 1; i >= 0; i--) {
                    data[dest + i] = data[start + i];
                }
                data[dest + lineLen] = 0x0A;
            }
            
            cursor = dest;
            ht.insertWithGrow(h1, h2);
        }
        
        // Move to previous line
        end = start - 1;
    }
    
    // Write output: kept lines from cursor to end
    mkdirSync('/output', { recursive: true });
    writeFileSync(outputPath, Buffer.from(data.subarray(cursor)));
}

// ============================================================
// ENTRY POINT
// ============================================================
function main() {
    try {
        const inputId = findInputFile();
        processFile(inputId);
        process.exit(0);
    } catch (err) {
        console.error('Error:', err);
        process.exit(1);
    }
}

main();
