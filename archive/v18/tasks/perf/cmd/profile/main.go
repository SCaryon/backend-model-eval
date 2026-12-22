package main

import (
	"atelier/desk/internal/loadtest"
	"fmt"
	"os"
	"sort"
	"strconv"
)

func main() {
	size, seed := 800, 7
	if len(os.Args) > 1 {
		size, _ = strconv.Atoi(os.Args[1])
	}
	if len(os.Args) > 2 {
		seed, _ = strconv.Atoi(os.Args[2])
	}
	if size < 200 || size > 80000 || size%200 != 0 || seed < 1 || seed > 100000 {
		panic("profile [size=200..80000 step 200] [seed=1..100000]")
	}
	s := loadtest.Measure(seed, size)
	if s.Error != "" {
		panic(s.Error)
	}
	var a []int64
	for i, l := range s.Lanes {
		if l.Error != "" {
			panic(l.Error)
		}
		fmt.Println(i, l.Count, l.Digest)
		a = append(a, l.Micros...)
	}
	sort.Slice(a, func(i, j int) bool { return a[i] < a[j] })
	fmt.Printf("writes %d us, export %d us, peak RSS %d KiB, P99 %d us, pages/s %.1f\n", s.WriteMicros, s.ReadMicros, s.PeakKiB, a[(99*len(a)+99)/100-1], float64(len(a))*1e6/float64(s.ReadMicros))
}
