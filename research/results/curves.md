# Learning curves

Exploratory. Prediction quality as the training data grows, with the most recent N sessions and a fixed evaluation set (validation split for public datasets). `hit@t0.10` = share of navigations hit when prefetching every candidate with calibrated probability ≥ 0.10 (gate 1a asks for 0.25). `unseen` = targets never seen in training (sure misses).

## retailrocket

| sessions | transitions | model | Hit@1 | Hit@3 | Hit@5 | unseen | hit@t0.10 | ece |
|---|---|---|---|---|---|---|---|---|
| 1,000 | 2,302 | markov2 | 0.010 | 0.012 | 0.013 | 0.829 | 0.003 | 0.000 |
| 1,000 | 2,302 | sknn | 0.022 | 0.037 | 0.042 | 0.829 | 0.014 | 0.001 |
| 3,000 | 7,149 | markov2 | 0.021 | 0.029 | 0.031 | 0.658 | 0.002 | 0.000 |
| 3,000 | 7,149 | sknn | 0.043 | 0.074 | 0.086 | 0.658 | 0.030 | 0.001 |
| 10,000 | 24,020 | markov2 | 0.038 | 0.060 | 0.066 | 0.445 | 0.013 | 0.000 |
| 10,000 | 24,020 | sknn | 0.068 | 0.120 | 0.139 | 0.445 | 0.038 | 0.001 |
| 30,000 | 72,907 | markov2 | 0.054 | 0.092 | 0.107 | 0.268 | 0.027 | 0.000 |
| 30,000 | 72,907 | sknn | 0.091 | 0.156 | 0.185 | 0.268 | 0.064 | 0.001 |
| 100,000 | 249,912 | markov2 | 0.070 | 0.126 | 0.154 | 0.146 | 0.040 | 0.001 |
| 100,000 | 249,912 | sknn | 0.108 | 0.185 | 0.221 | 0.146 | 0.077 | 0.001 |
| 237,695 | 622,602 | markov2 | 0.080 | 0.145 | 0.180 | 0.099 | 0.054 | 0.001 |
| 237,695 | 622,602 | sknn | 0.119 | 0.199 | 0.236 | 0.099 | 0.113 | 0.000 |

## diginetica

| sessions | transitions | model | Hit@1 | Hit@3 | Hit@5 | unseen | hit@t0.10 | ece |
|---|---|---|---|---|---|---|---|---|
| 1,000 | 3,364 | markov2 | 0.007 | 0.010 | 0.010 | 0.778 | 0.000 | 0.000 |
| 1,000 | 3,364 | sknn | 0.017 | 0.036 | 0.048 | 0.778 | 0.000 | 0.000 |
| 3,000 | 10,557 | markov2 | 0.017 | 0.028 | 0.032 | 0.595 | 0.000 | 0.000 |
| 3,000 | 10,557 | sknn | 0.030 | 0.067 | 0.089 | 0.595 | 0.001 | 0.000 |
| 10,000 | 38,090 | markov2 | 0.027 | 0.053 | 0.066 | 0.372 | 0.001 | 0.000 |
| 10,000 | 38,090 | sknn | 0.049 | 0.103 | 0.136 | 0.372 | 0.005 | 0.000 |
| 30,000 | 121,014 | markov2 | 0.036 | 0.079 | 0.102 | 0.206 | 0.002 | 0.000 |
| 30,000 | 121,014 | sknn | 0.061 | 0.129 | 0.174 | 0.206 | 0.010 | 0.000 |
| 100,000 | 411,688 | markov2 | 0.044 | 0.098 | 0.135 | 0.096 | 0.005 | 0.000 |
| 100,000 | 411,688 | sknn | 0.068 | 0.144 | 0.195 | 0.096 | 0.020 | 0.000 |
| 181,074 | 738,364 | markov2 | 0.047 | 0.103 | 0.143 | 0.066 | 0.005 | 0.000 |
| 181,074 | 738,364 | sknn | 0.069 | 0.147 | 0.197 | 0.066 | 0.021 | 0.001 |

## yoochoose

| sessions | transitions | model | Hit@1 | Hit@3 | Hit@5 | unseen | hit@t0.10 | ece |
|---|---|---|---|---|---|---|---|---|
| 1,000 | 3,136 | markov2 | 0.063 | 0.118 | 0.143 | 0.345 | 0.040 | 0.000 |
| 1,000 | 3,136 | sknn | 0.078 | 0.157 | 0.206 | 0.345 | 0.035 | 0.000 |
| 3,000 | 9,380 | markov2 | 0.091 | 0.164 | 0.205 | 0.236 | 0.072 | 0.000 |
| 3,000 | 9,380 | sknn | 0.098 | 0.198 | 0.258 | 0.236 | 0.067 | 0.000 |
| 10,000 | 30,552 | markov2 | 0.118 | 0.218 | 0.268 | 0.147 | 0.119 | 0.001 |
| 10,000 | 30,552 | sknn | 0.116 | 0.230 | 0.297 | 0.147 | 0.107 | 0.000 |
| 30,000 | 85,819 | markov2 | 0.137 | 0.253 | 0.313 | 0.091 | 0.147 | 0.001 |
| 30,000 | 85,819 | sknn | 0.126 | 0.248 | 0.319 | 0.091 | 0.110 | 0.001 |
| 100,000 | 303,136 | markov2 | 0.149 | 0.285 | 0.354 | 0.058 | 0.197 | 0.001 |
| 100,000 | 303,136 | sknn | 0.134 | 0.263 | 0.337 | 0.058 | 0.156 | 0.001 |
| 300,000 | 954,803 | markov2 | 0.162 | 0.305 | 0.383 | 0.044 | 0.191 | 0.001 |
| 300,000 | 954,803 | sknn | 0.139 | 0.270 | 0.347 | 0.044 | 0.184 | 0.001 |
| 1,000,000 | 3,019,633 | markov2 | 0.162 | 0.311 | 0.389 | 0.037 | 0.194 | 0.001 |
| 1,000,000 | 3,019,633 | sknn | 0.140 | 0.272 | 0.349 | 0.037 | 0.227 | 0.001 |
| 3,000,000 | 8,846,258 | markov2 | 0.160 | 0.305 | 0.383 | 0.034 | 0.210 | 0.000 |
| 3,000,000 | 8,846,258 | sknn | 0.140 | 0.272 | 0.349 | 0.034 | 0.203 | 0.001 |
| 6,353,176 | 18,443,195 | markov2 | 0.156 | 0.298 | 0.375 | 0.034 | 0.204 | 0.001 |
| 6,353,176 | 18,443,195 | sknn | 0.140 | 0.272 | 0.349 | 0.034 | 0.193 | 0.001 |

## Reading

- **YOOCHOOSE plateaus around 300,000 sessions.** Hit@3 stays at ≈0.30 and the prefetch hit rate at t = 0.10 at ≈0.20–0.23, from 300k to 6.4M sessions. Twenty times more data does not move it. The densest store reaches a ceiling **below** gate 1a (0.25).
- **RetailRocket and Diginetica are still rising at their full size, but slowly.** RetailRocket's Session-kNN goes 0.038 → 0.077 → 0.113 between 10k, 100k and 238k sessions. Diginetica stays at 0.02.
- **What grows with data is mostly coverage of the catalogue.** The share of targets never seen in training falls from ~80% at 1k sessions to 3–10% at full size, and the curves flatten once it is below ~5%. After that, the limit is how spread out the shoppers' choices are, not how much data there is.

**Conclusion:** at product level, with the whole catalogue as candidates, more traffic is not the missing ingredient: even 6M sessions stay below the gate. What could change the outcome is **more information per prediction** (candidates restricted to the links on the page, page types, position in listings), not more of the same data.
