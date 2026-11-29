# INCLUDE checker evaluation

45 takes across 15 signs. Each positive excludes the take being scored. Every take is also compared against the 14 other signs. Thresholds were selected using these same held-out scores, so results describe this dataset and are not a separate validation run. The baseline replays the previous scoring rules over normalized video time.

## Before — webcam scorer

Positive pass rate 100.0%; negative rejection 86.0%.

| Sign | Pass | False accept | Threshold |
| --- | --- | --- | --- |
| baby | 100.0% | 40.5% | 73 |
| bad | 100.0% | 7.1% | 73 |
| brother | 100.0% | 11.9% | 73 |
| family | 100.0% | 14.3% | 73 |
| father | 100.0% | 52.4% | 73 |
| friend | 100.0% | 16.7% | 73 |
| good | 100.0% | 14.3% | 73 |
| happy | 100.0% | 9.5% | 73 |
| hello | 100.0% | 11.9% | 73 |
| house | 100.0% | 0.0% | 73 |
| mother | 100.0% | 2.4% | 73 |
| sad | 100.0% | 0.0% | 73 |
| sick | 100.0% | 7.1% | 73 |
| sister | 100.0% | 19.0% | 73 |
| thank_you | 100.0% | 2.4% | 73 |

Confusion matrix. Each row has three held-out takes. Predictions use the highest passing score.

| Actual | baby | bad | brother | family | father | friend | good | happy | hello | house | mother | sad | sick | sister | thank_you | Reject |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| baby | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| bad | 0 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| brother | 0 | 0 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 0 |
| family | 0 | 0 | 0 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| father | 0 | 0 | 0 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 0 | 0 |
| friend | 0 | 0 | 0 | 0 | 0 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| good | 0 | 0 | 0 | 0 | 0 | 0 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| happy | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| hello | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| house | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 3 | 0 | 0 | 0 | 0 | 0 | 0 |
| mother | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 2 | 0 | 0 | 0 | 0 | 0 |
| sad | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 3 | 0 | 0 | 0 | 0 |
| sick | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 3 | 0 | 0 | 0 |
| sister | 0 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 2 | 0 | 0 |
| thank_you | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 |

## After — whole-attempt DTW

Positive pass rate 100.0%; negative rejection 97.5%.

| Sign | Pass | False accept | Threshold |
| --- | --- | --- | --- |
| baby | 100.0% | 0.0% | 76.6 |
| bad | 100.0% | 0.0% | 75.9 |
| brother | 100.0% | 7.1% | 78.7 |
| family | 100.0% | 0.0% | 68 |
| father | 100.0% | 31.0% | 48.4 |
| friend | 100.0% | 0.0% | 82.6 |
| good | 100.0% | 0.0% | 87 |
| happy | 100.0% | 0.0% | 77.3 |
| hello | 100.0% | 0.0% | 85.3 |
| house | 100.0% | 0.0% | 84.5 |
| mother | 100.0% | 0.0% | 84.9 |
| sad | 100.0% | 0.0% | 83.1 |
| sick | 100.0% | 0.0% | 79.9 |
| sister | 100.0% | 0.0% | 86.5 |
| thank_you | 100.0% | 0.0% | 84.4 |

Confusion matrix. Each row has three held-out takes. Predictions use the highest passing score.

| Actual | baby | bad | brother | family | father | friend | good | happy | hello | house | mother | sad | sick | sister | thank_you | Reject |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| baby | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| bad | 0 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| brother | 0 | 0 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| family | 0 | 0 | 0 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| father | 0 | 0 | 0 | 0 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| friend | 0 | 0 | 0 | 0 | 0 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| good | 0 | 0 | 0 | 0 | 0 | 0 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| happy | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| hello | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| house | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 3 | 0 | 0 | 0 | 0 | 0 | 0 |
| mother | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 3 | 0 | 0 | 0 | 0 | 0 |
| sad | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 3 | 0 | 0 | 0 | 0 |
| sick | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 3 | 0 | 0 | 0 |
| sister | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 3 | 0 | 0 |
| thank_you | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 3 | 0 |

## Highest-scoring false accepts

- sister → brother (take 2, 81.3)

- sister → brother (take 1, 79.0)

- sister → brother (take 3, 78.9)

- family → father (take 2, 61.8)

- family → father (take 3, 58.8)

- baby → father (take 1, 57.4)

- family → father (take 1, 57.0)

- baby → father (take 2, 55.7)

- sick → father (take 2, 51.7)

- baby → father (take 3, 51.7)

- thank_you → father (take 3, 51.5)

- thank_you → father (take 2, 50.8)

## What separates nearby signs

- good → bad, mean of the three cross-sign matches out of 100. handshape 66.6, location 82.2, movement 62.2.

- bad → good, mean of the three cross-sign matches out of 100. handshape 64.7, location 78.6, movement 60.9.

- sad → sick, mean of the three cross-sign matches out of 100. handshape 29.2, location 33.0, movement 37.7.

- sick → sad, mean of the three cross-sign matches out of 100. handshape 70.6, location 25.3, movement 43.5.

- father → friend, mean of the three cross-sign matches out of 100. handshape 57.9, location 62.4, movement 55.1.

- family → father, mean of the three cross-sign matches out of 100. handshape 61.7, location 66.0, movement 47.3.
