package main

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestParseTrustedProxiesEmpty(t *testing.T) {
	nets, err := parseTrustedProxies("")
	require.NoError(t, err)
	require.Nil(t, nets)
}

func TestParseTrustedProxiesCIDROrIP(t *testing.T) {
	nets, err := parseTrustedProxies("172.30.0.0/24, 172.19.0.3 ")
	require.NoError(t, err)
	require.Len(t, nets, 2)
	require.Equal(t, "172.30.0.0/24", nets[0].String())
	require.Equal(t, "172.19.0.3/32", nets[1].String())
}

func TestParseTrustedProxiesRejectsGarbage(t *testing.T) {
	_, err := parseTrustedProxies("not-an-ip")
	require.Error(t, err)
	_, err = parseTrustedProxies("10.0.0.0/33")
	require.Error(t, err)
}