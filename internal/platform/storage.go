package platform

import (
	"bytes"
	"context"
	"errors"
	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
	"io"
	"os"
	"regexp"
)

func Env(name, fallback string) string {
	if s := os.Getenv(name); s != "" {
		return s
	}
	return fallback
}

type Storage struct {
	client *minio.Client
	bucket string
}

func Connect(ctx context.Context) (*Storage, error) {
	client, err := minio.New(Env("STORAGE_ADDR", "127.0.0.1:59001"), &minio.Options{
		Creds:  credentials.NewStaticV4(Env("STORAGE_USER", "piano"), Env("STORAGE_PASSWORD", "piano-local"), ""),
		Secure: os.Getenv("STORAGE_TLS") == "true", Region: Env("STORAGE_REGION", "us-east-1"), BucketLookup: minio.BucketLookupPath,
	})
	if err != nil {
		return nil, err
	}
	store := &Storage{client, Env("STORAGE_BUCKET", "scores")}
	exists, err := client.BucketExists(ctx, store.bucket)
	if err != nil {
		return nil, err
	}
	if !exists {
		if err = client.MakeBucket(ctx, store.bucket, minio.MakeBucketOptions{}); err != nil {
			if ok, _ := client.BucketExists(ctx, store.bucket); !ok {
				return nil, err
			}
		}
	}
	return store, nil
}
func (s *Storage) Ready(ctx context.Context) bool {
	ok, err := s.client.BucketExists(ctx, s.bucket)
	return ok && err == nil
}
func (s *Storage) Put(ctx context.Context, key string, b []byte) error {
	_, err := s.client.PutObject(ctx, s.bucket, key, bytes.NewReader(b), int64(len(b)), minio.PutObjectOptions{DisableMultipart: true})
	return err
}
func (s *Storage) Get(ctx context.Context, key string) ([]byte, error) {
	obj, err := s.client.GetObject(ctx, s.bucket, key, minio.GetObjectOptions{})
	if err != nil {
		return nil, err
	}
	defer obj.Close()
	const max = 64 << 20
	b, err := io.ReadAll(io.LimitReader(obj, max+1))
	if len(b) > max {
		return nil, errors.New("object too large")
	}
	return b, err
}

// CleanupTest removes only disposable test buckets created by the integration runner.
func (s *Storage) CleanupTest(ctx context.Context, name string) error {
	if !regexp.MustCompile("^qa[0-9]{11,20}$").MatchString(name) || name != s.bucket {
		return errors.New("invalid temporary bucket")
	}
	for obj := range s.client.ListObjects(ctx, s.bucket, minio.ListObjectsOptions{Recursive: true}) {
		if obj.Err != nil {
			return obj.Err
		}
		if err := s.client.RemoveObject(ctx, name, obj.Key, minio.RemoveObjectOptions{}); err != nil {
			return err
		}
	}
	return s.client.RemoveBucket(ctx, name)
}
