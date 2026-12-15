package main

import (
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestDockerfileCopiesGoEmbedPaths(t *testing.T) {
	root := filepath.Join("..")
	df, err := os.ReadFile(filepath.Join(root, "Dockerfile"))
	require.NoError(t, err)
	docker := string(df)

	src, err := os.ReadFile("admin_static.go")
	require.NoError(t, err)
	re := regexp.MustCompile(`//go:embed\s+(\S+)`)
	matches := re.FindAllStringSubmatch(string(src), -1)
	require.NotEmpty(t, matches)
	for _, m := range matches {
		pattern := m[1]
		dir := strings.TrimSuffix(pattern, "/*")
		dir = strings.TrimSuffix(dir, "/...")
		require.True(t, strings.Contains(docker, "COPY server/"),
			"Dockerfile must COPY server/ tree for go:embed %q", pattern)
		_, err := os.Stat(dir)
		require.NoError(t, err, "embedded path %q must exist", dir)
	}
}