/* =====================================================================
   TwinFit - algorithms.js
   Classic algorithms from the Algorithms: Analysis & Design lectures,
   used for real jobs inside the store:
     - Insertion sort  (Lecture 1)  -> sort the small catalogue by price
     - Max-heap / heap sort / top-K (Heap Sort lecture) -> "best fit for
       my twin" ranking
     - Breadth-First Search (Graphs lecture) -> "complete the look"
   ===================================================================== */
'use strict';

const Algo = {};

/* INSERTION-SORT(A): O(n^2) worst case, but fast for small / nearly sorted
   lists such as a 12-item catalogue. Stable. */
Algo.insertionSort = function (arr, key = x => x, desc = false) {
  const a = arr.slice();
  for (let j = 1; j < a.length; j++) {
    const item = a[j];
    let i = j - 1;
    while (i >= 0 && (desc ? key(a[i]) < key(item) : key(a[i]) > key(item))) {
      a[i + 1] = a[i];
      i--;
    }
    a[i + 1] = item;
  }
  return a;
};

/* Max-heap stored in an array; parent(i) = floor((i-1)/2), left = 2i+1, right = 2i+2 (0-based). */
Algo.MaxHeap = class {
  constructor(key = x => x) { this.a = []; this.key = key; }
  get size() { return this.a.length; }
  push(x) { // INSERT: add at the end, then sift up
    const a = this.a; a.push(x);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.key(a[p]) >= this.key(a[i])) break;
      [a[p], a[i]] = [a[i], a[p]]; i = p;
    }
  }
  pop() { // EXTRACT-MAX
    const a = this.a;
    if (!a.length) return undefined;
    const top = a[0], last = a.pop();
    if (a.length) { a[0] = last; this.heapify(0); }
    return top;
  }
  heapify(i) { // MAX-HEAPIFY: sink a small value to its place
    const a = this.a, n = a.length;
    for (;;) {
      const l = 2 * i + 1, r = l + 1;
      let largest = i;
      if (l < n && this.key(a[l]) > this.key(a[largest])) largest = l;
      if (r < n && this.key(a[r]) > this.key(a[largest])) largest = r;
      if (largest === i) return;
      [a[i], a[largest]] = [a[largest], a[i]];
      i = largest;
    }
  }
  static build(items, key) { // BUILD-MAX-HEAP: heapify bottom-up, O(n)
    const h = new Algo.MaxHeap(key);
    h.a = items.slice();
    for (let i = (h.a.length >> 1) - 1; i >= 0; i--) h.heapify(i);
    return h;
  }
};

/* HEAPSORT(A): build once, extract the maximum n-1 times -> descending order. O(n log n), not stable. */
Algo.heapSortDesc = function (items, key = x => x) {
  const h = Algo.MaxHeap.build(items, key);
  const out = [];
  while (h.size) out.push(h.pop());
  return out;
};

/* Top-K with a heap: O(n + k log n). */
Algo.topK = function (items, k, key) {
  const h = Algo.MaxHeap.build(items, key);
  const out = [];
  while (h.size && out.length < k) out.push(h.pop());
  return out;
};

/* Build an adjacency list from an edge list (undirected graph). */
Algo.adjacency = function (edges) {
  const adj = {};
  for (const [u, v] of edges) {
    (adj[u] = adj[u] || []).push(v);
    (adj[v] = adj[v] || []).push(u);
  }
  return adj;
};

/* BFS(G, s): explore layer by layer with a FIFO queue; returns the
   distance (number of edges) from s to every reachable vertex. */
Algo.bfs = function (adj, s) {
  const dist = { [s]: 0 }, parent = { [s]: null };
  const queue = [s];
  let head = 0;
  while (head < queue.length) {
    const u = queue[head++];
    for (const v of adj[u] || []) {
      if (!(v in dist)) { // mark visited when enqueued (common mistake: marking too late)
        dist[v] = dist[u] + 1; parent[v] = u; queue.push(v);
      }
    }
  }
  return { dist, parent };
};
