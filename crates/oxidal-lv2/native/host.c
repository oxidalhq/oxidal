#define _POSIX_C_SOURCE 200809L
// Bounded Lilv/LV2 ownership boundary. Plugins are trusted native code, not sandboxed.
#include <lilv/lilv.h>
#include <lv2/atom/atom.h>
#include <lv2/atom/util.h>
#include <lv2/resize-port/resize-port.h>
#include <lv2/buf-size/buf-size.h>
#include <lv2/options/options.h>
#include <lv2/parameters/parameters.h>
#include <lv2/urid/urid.h>
#include <lv2/worker/worker.h>
#include <lv2/state/state.h>
#include <lv2/units/units.h>
#include <stdatomic.h>
#include <stddef.h>
#include <time.h>
#include <math.h>
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <errno.h>
#define MAX_PORTS 128
#define MAX_URIS 256
#define ATOM_BYTES 16384
static _Thread_local char error[512];
static int fail(const char* message) { snprintf(error, sizeof(error), "%s", message); return -1; }
const char* ox_lv2_error(void) { return error; }
void* ox_lv2_world(const char* bundle) {
    LilvWorld* w = lilv_world_new();
    if (!w) { fail("Lilv world allocation failed"); return NULL; }
    if (bundle) {
        LilvNode* uri = lilv_new_file_uri(w, NULL, bundle);
        if (!uri) { lilv_world_free(w); fail("Invalid bundle path"); return NULL; }
        lilv_world_load_bundle(w, uri); lilv_node_free(uri);
    } else { lilv_world_load_all(w); }
    return w;
}
void ox_lv2_world_free(void* world) { lilv_world_free(world); }
uint32_t ox_lv2_count(void* world) { return lilv_plugins_size(lilv_world_get_all_plugins(world)); }
const LilvPlugin* ox_lv2_plugin(void* world, uint32_t index) {
    const LilvPlugins* plugins = lilv_world_get_all_plugins(world);
    uint32_t n = 0;
    LILV_FOREACH(plugins, i, plugins) { if (n++ == index) return lilv_plugins_get(plugins, i); }
    return NULL;
}
const LilvPlugin* ox_lv2_find(void* world, const char* uri) {
    LilvNode* node = lilv_new_uri(world, uri);
    const LilvPlugin* plugin = node ? lilv_plugins_get_by_uri(lilv_world_get_all_plugins(world), node) : NULL;
    lilv_node_free(node); return plugin;
}
const char* ox_lv2_uri(const LilvPlugin* p) { return lilv_node_as_uri(lilv_plugin_get_uri(p)); }
// Lilv returns an owned name node. Copy before releasing it; Rust copies this
// thread-local result before any subsequent metadata call.
const char* ox_lv2_name(const LilvPlugin* p) {
    static _Thread_local char name[4097];
    LilvNode* n = lilv_plugin_get_name(p);
    const char* text = n ? lilv_node_as_string(n) : NULL;
    if (!text || !*text || strlen(text) >= sizeof(name)) {
        lilv_node_free(n); return NULL;
    }
    memcpy(name, text, strlen(text) + 1);
    lilv_node_free(n); return name;
}
// The plugin's most specific lv2core class URI ("...#DelayPlugin"), read from its
// own rdf:type so it works without lv2core class data installed.
const char* ox_lv2_class(void* world, const LilvPlugin* p) {
    static _Thread_local char found[256];
    static const char core[] = "http://lv2plug.in/ns/lv2core#";
    LilvNode* type = lilv_new_uri(world, "http://www.w3.org/1999/02/22-rdf-syntax-ns#type");
    LilvNodes* types = type ? lilv_plugin_get_value(p, type) : NULL;
    const char* result = NULL;
    LILV_FOREACH(nodes, i, types) {
        const LilvNode* n = lilv_nodes_get(types, i);
        const char* uri = lilv_node_is_uri(n) ? lilv_node_as_uri(n) : NULL;
        if (uri && !strncmp(uri, core, sizeof(core) - 1) && strcmp(uri + sizeof(core) - 1, "Plugin")
            && strlen(uri) < sizeof(found)) {
            memcpy(found, uri, strlen(uri) + 1); result = found; break;
        }
    }
    lilv_nodes_free(types); lilv_node_free(type);
    return result;
}
// The author's name is an owned node, copied like the plugin name.
const char* ox_lv2_author(const LilvPlugin* p) {
    static _Thread_local char author[4097];
    LilvNode* n = lilv_plugin_get_author_name(p);
    const char* text = n ? lilv_node_as_string(n) : NULL;
    if (!text || !*text || strlen(text) >= sizeof(author)) {
        lilv_node_free(n); return NULL;
    }
    memcpy(author, text, strlen(text) + 1);
    lilv_node_free(n); return author;
}
uint32_t ox_lv2_ports(const LilvPlugin* p) { return lilv_plugin_get_num_ports(p); }
const char* ox_lv2_symbol(const LilvPlugin* p, uint32_t index) {
    const LilvPort* port = lilv_plugin_get_port_by_index(p, index);
    return port ? lilv_node_as_string(lilv_port_get_symbol(p, port)) : NULL;
}
// New metadata calls use one thread-local copy. Rust copies it before calling again.
static _Thread_local char metadata[4097];
static const char* copy_metadata(const char* text) {
    if (!text || !*text || strlen(text) >= sizeof(metadata)) return NULL;
    memcpy(metadata, text, strlen(text) + 1); return metadata;
}
static const LilvNode* only_node(const LilvNodes* nodes) {
    return nodes && lilv_nodes_size(nodes) == 1 ? lilv_nodes_get_first(nodes) : NULL;
}
static LilvNodes* port_values(void* world, const LilvPlugin* p, const LilvPort* port, const char* uri) {
    LilvNode* predicate = lilv_new_uri(world, uri);
    LilvNodes* values = predicate ? lilv_port_get_value(p, port, predicate) : NULL;
    lilv_node_free(predicate); return values;
}
static LilvNodes* node_values(void* world, const LilvNode* subject, const char* uri) {
    // Lilv logs an error when asked for properties of plain text, so only resources are asked.
    if (!subject || !(lilv_node_is_uri(subject) || lilv_node_is_blank(subject))) return NULL;
    LilvNode* predicate = lilv_new_uri(world, uri);
    LilvNodes* values = predicate ? lilv_world_find_nodes(world, subject, predicate, NULL) : NULL;
    lilv_node_free(predicate); return values;
}
// Copy decoded local paths before freeing the Lilv nodes and URI storage.
const char* ox_lv2_artwork_path(void* world, const LilvPlugin* p, int bundle) {
    LilvNodes* guis = NULL;
    LilvNodes* thumbnails = NULL;
    const LilvNode* file = NULL;
    if (bundle) {
        file = lilv_plugin_get_bundle_uri(p);
    } else {
        LilvNode* relation = lilv_new_uri(world, "http://moddevices.com/ns/modgui#gui");
        guis = relation ? lilv_plugin_get_value(p, relation) : NULL;
        lilv_node_free(relation);
        thumbnails = node_values(world, only_node(guis), "http://moddevices.com/ns/modgui#thumbnail");
        file = only_node(thumbnails);
    }
    const char* uri = file && lilv_node_is_uri(file) ? lilv_node_as_uri(file) : NULL;
    char* host = NULL;
    char* path = uri && !strncmp(uri, "file://", 7) ? lilv_file_uri_parse(uri, &host) : NULL;
    const char* result = (!host || !*host) ? copy_metadata(path) : NULL;
    lilv_free(path); lilv_free(host);
    lilv_nodes_free(thumbnails); lilv_nodes_free(guis);
    return result;
}
static const char* node_text(const LilvNode* node) {
    return node && lilv_node_is_string(node) ? lilv_node_as_string(node) : NULL;
}
static const char* standard_unit_symbol(const char* uri) {
    if (!uri) return NULL;
    static const char prefix[] = "http://lv2plug.in/ns/extensions/units#";
    if (strncmp(uri, prefix, sizeof(prefix) - 1)) return NULL;
    const char* id = uri + sizeof(prefix) - 1;
    static const char* const units[][2] = {
        {"bar","bars"},{"beat","beats"},{"bpm","BPM"},{"cent","ct"},
        {"cm","cm"},{"db","dB"},{"degree","deg"},{"frame","frames"},
        {"hz","Hz"},{"inch","in"},{"khz","kHz"},{"km","km"},
        {"m","m"},{"mhz","MHz"},{"midiNote","note"},{"mile","mi"},
        {"min","min"},{"mm","mm"},{"ms","ms"},{"oct","oct"},
        {"pc","%"},{"s","s"},{"semitone12TET","semi"}
    };
    for (size_t i=0;i<sizeof(units)/sizeof(units[0]);++i) if (!strcmp(id,units[i][0])) return units[i][1];
    return NULL;
}
// field: 0 name, 1 unit symbol, 2 unit URI, 3 group label, 4 group URI, 5 group symbol.
const char* ox_lv2_port_metadata(void* world, const LilvPlugin* p, uint32_t index, uint32_t field) {
    const LilvPort* port = lilv_plugin_get_port_by_index(p,index);
    if (!port) return NULL;
    if (field == 0) {
        LilvNode* name = lilv_port_get_name(p,port);
        const char* result = copy_metadata(node_text(name));
        lilv_node_free(name); return result;
    }
    const char* relation = field <= 2 ? LV2_UNITS__unit : "http://lv2plug.in/ns/ext/port-groups#group";
    LilvNodes* parents = port_values(world,p,port,relation);
    const LilvNode* parent = only_node(parents);
    const char* result = NULL;
    LilvNodes* values = NULL;
    if (parent && (field == 2 || field == 4)) {
        result = copy_metadata(lilv_node_is_uri(parent) ? lilv_node_as_uri(parent) : NULL);
    } else if (parent && (field == 1 || field == 5)) {
        values = node_values(world,parent,field == 1 ? LV2_UNITS__symbol : LV2_CORE__symbol);
        const char* text = node_text(only_node(values));
        if (!text && field == 1 && lilv_node_is_uri(parent)) text = standard_unit_symbol(lilv_node_as_uri(parent));
        result = copy_metadata(text);
    } else if (parent && field == 3) {
        static const char* const names[] = {LV2_CORE__name,"http://www.w3.org/2000/01/rdf-schema#label",LV2_CORE__symbol};
        for (size_t i=0;i<sizeof(names)/sizeof(names[0]);++i) {
            values = node_values(world,parent,names[i]);
            result = copy_metadata(node_text(only_node(values)));
            lilv_nodes_free(values); values = NULL;
            if (result) break;
        }
    }
    lilv_nodes_free(values); lilv_nodes_free(parents); return result;
}
int ox_lv2_display_priority(void* world, const LilvPlugin* p, uint32_t index, int32_t* priority) {
    const LilvPort* port = lilv_plugin_get_port_by_index(p,index);
    if (!port) return 0;
    LilvNodes* values = port_values(world,p,port,"http://lv2plug.in/ns/ext/port-props#displayPriority");
    const LilvNode* value = only_node(values);
    int found = 0;
    if (value && lilv_node_is_int(value)) {
        const char* text = lilv_node_as_string(value); char* end = NULL;
        errno = 0; long parsed = text ? strtol(text,&end,10) : -1;
        if (text && end && end != text && !*end && !errno && parsed >= 0 && parsed <= INT32_MAX) { *priority=(int32_t)parsed; found=1; }
    }
    lilv_nodes_free(values); return found;
}
// field: 0 rdfs:comment, 1 doap:homepage. No web request or plugin execution.
const char* ox_lv2_plugin_metadata(void* world, const LilvPlugin* p, uint32_t field) {
    const char* uri = field == 0 ? "http://www.w3.org/2000/01/rdf-schema#comment" : "http://usefulinc.com/ns/doap#homepage";
    LilvNode* predicate = lilv_new_uri(world,uri);
    // Lilv 0.24 returns one text value even when a description repeats rdfs:comment,
    // so only repeated addresses (homepage) can be recognised as unclear.
    LilvNodes* values = predicate ? lilv_plugin_get_value(p,predicate) : NULL;
    const LilvNode* value = only_node(values);
    const char* result = NULL;
    if (value)
        result = copy_metadata(field == 0 ? node_text(value) : lilv_node_is_uri(value) ? lilv_node_as_uri(value) : NULL);
    lilv_nodes_free(values); lilv_node_free(predicate); return result;
}
static int is_class(LilvWorld* w, const LilvPlugin* p, const LilvPort* port, const char* uri) {
    LilvNode* node = lilv_new_uri(w, uri);
    int result = lilv_port_is_a(p, port, node); lilv_node_free(node); return result;
}
static int property(LilvWorld* w, const LilvPlugin* p, const LilvPort* port, const char* uri) {
    LilvNode* node = lilv_new_uri(w, uri);
    int result = lilv_port_has_property(p, port, node); lilv_node_free(node); return result;
}
// Copies up to `capacity` lv2:scalePoint values and labels into caller buffers
// (`labels` holds 65-byte slots). Labels over 64 bytes are skipped, never cut.
uint32_t ox_lv2_scale_points(const LilvPlugin* p, uint32_t index, float* values, char* labels, uint32_t capacity) {
    const LilvPort* port = lilv_plugin_get_port_by_index(p, index);
    if (!port) return 0;
    LilvScalePoints* points = lilv_port_get_scale_points(p, port);
    if (!points) return 0;
    uint32_t count = 0;
    LILV_FOREACH(scale_points, i, points) {
        if (count >= capacity) break;
        const LilvScalePoint* point = lilv_scale_points_get(points, i);
        const LilvNode* value = lilv_scale_point_get_value(point);
        const LilvNode* label = lilv_scale_point_get_label(point);
        const char* text = label ? lilv_node_as_string(label) : NULL;
        if (!value || !(lilv_node_is_float(value) || lilv_node_is_int(value)) || !text || !*text || strlen(text) > 64) continue;
        values[count] = lilv_node_as_float(value);
        memcpy(labels + count * 65, text, strlen(text) + 1);
        count++;
    }
    lilv_scale_points_free(points);
    return count;
}
// flags: audio, control, input, output, integer, toggled, sampleRate, logarithmic, latency, Atom, invalid Atom metadata.
int ox_lv2_port(void* world, const LilvPlugin* p, uint32_t index, float* def, float* min, float* max) {
    LilvWorld* w = world; const LilvPort* port = lilv_plugin_get_port_by_index(p, index);
    if (!port) return fail("Missing port");
    int flags = is_class(w,p,port,LV2_CORE__AudioPort) | (is_class(w,p,port,LV2_CORE__ControlPort)<<1)
      | (is_class(w,p,port,LV2_CORE__InputPort)<<2) | (is_class(w,p,port,LV2_CORE__OutputPort)<<3)
      | (property(w,p,port,LV2_CORE__integer)<<4) | (property(w,p,port,LV2_CORE__toggled)<<5)
      | (property(w,p,port,LV2_CORE__sampleRate)<<6)
      | (property(w,p,port,"http://lv2plug.in/ns/ext/port-props#logarithmic")<<7)
      | (property(w,p,port,LV2_CORE__reportsLatency)<<8)
      | (property(w,p,port,LV2_CORE__enumeration)<<11)
      | (property(w,p,port,"http://lv2plug.in/ns/ext/port-props#notOnGUI")<<12);
    LilvNode* designation=lilv_new_uri(w,LV2_CORE__designation);
    LilvNode* value=lilv_port_get(p,port,designation);
    LilvNode* latency=lilv_new_uri(w,LV2_CORE__latency);
    if (value && lilv_node_equals(value,latency)) flags|=256;
    lilv_node_free(designation);lilv_node_free(value);lilv_node_free(latency);
    if (is_class(w,p,port,LV2_ATOM__AtomPort)) {
        flags|=512;
        LilvNode* key=lilv_new_uri(w,LV2_ATOM__bufferType);
        LilvNodes* types=lilv_port_get_value(p,port,key);lilv_node_free(key);
        LilvNode* sequence=lilv_new_uri(w,LV2_ATOM__Sequence);
        if (!lilv_nodes_contains(types,sequence)) flags|=1024;
        lilv_nodes_free(types);lilv_node_free(sequence);
        key=lilv_new_uri(w,LV2_RESIZE_PORT__minimumSize);
        LilvNode* minimum=lilv_port_get(p,port,key);lilv_node_free(key);
        if (minimum && (!lilv_node_is_int(minimum) || lilv_node_as_int(minimum)<0 || lilv_node_as_int(minimum)>ATOM_BYTES)) flags|=1024;
        lilv_node_free(minimum);
    }
    LilvNode *d=NULL,*lo=NULL,*hi=NULL; lilv_port_get_range(p,port,&d,&lo,&hi);
    *def=d?lilv_node_as_float(d):NAN; *min=lo?lilv_node_as_float(lo):NAN; *max=hi?lilv_node_as_float(hi):NAN;
    lilv_node_free(d);lilv_node_free(lo);lilv_node_free(hi);
    return flags;
}
/* power_of_two: whether the host's block size can honour powerOf2BlockLength. */
static int features_ok(LilvWorld* w, const LilvPlugin* p, int power_of_two) {
    LilvNodes* required=lilv_plugin_get_required_features(p);
    int ok=1;
    LILV_FOREACH(nodes,i,required) {
        const char* uri=lilv_node_as_uri(lilv_nodes_get(required,i));
        if (uri && !power_of_two && !strcmp(uri,LV2_BUF_SIZE__powerOf2BlockLength)) {
            fail("Plugin needs a power-of-two buffer; choose 64 or 128 samples"); ok=0;break;
        }
        if (!uri || (strcmp(uri,LV2_URID__map) && strcmp(uri,LV2_URID__unmap)
            && strcmp(uri,LV2_WORKER__schedule) && strcmp(uri,LV2_OPTIONS__options) && strcmp(uri,LV2_BUF_SIZE__boundedBlockLength)
            && strcmp(uri,LV2_BUF_SIZE__fixedBlockLength) && strcmp(uri,LV2_BUF_SIZE__powerOf2BlockLength))) {
            fail(uri?uri:"Invalid required feature"); ok=0;break;
        }
    }
    lilv_nodes_free(required);
    LilvNode* key=lilv_new_uri(w,LV2_OPTIONS__requiredOption);
    required=lilv_plugin_get_value(p,key);lilv_node_free(key);
    LILV_FOREACH(nodes,i,required) {
        const char* uri=lilv_node_as_uri(lilv_nodes_get(required,i));
        if (!uri || (strcmp(uri,LV2_BUF_SIZE__minBlockLength) && strcmp(uri,LV2_BUF_SIZE__maxBlockLength)
            && strcmp(uri,LV2_BUF_SIZE__nominalBlockLength) && strcmp(uri,LV2_PARAMETERS__sampleRate))) {
            fail(uri?uri:"Invalid required option");ok=0;break;
        }
    }
    lilv_nodes_free(required);return ok;
}
int ox_lv2_supported(void* w,const LilvPlugin* p) { return features_ok(w,p,1)?0:-1; }
// SPSC queues: audio owner produces requests and consumes responses; the
// background worker does the inverse. No allocation, lock or wake syscall in
// schedule_work/respond. Publication uses release/acquire, never volatile.
#define WORK_SLOTS 16
#define WORK_BYTES 4096
typedef struct {uint32_t size; _Alignas(max_align_t) unsigned char data[WORK_BYTES];} WorkMessage;
typedef struct {atomic_uint read, write; WorkMessage slots[WORK_SLOTS];} WorkQueue;
typedef struct {
    WorkQueue requests, responses;
    atomic_uint stopping, failed, finished;
    pthread_t thread;
    int started;
    LilvInstance* instance;
    const LV2_Worker_Interface* interface;
    LV2_Worker_Schedule schedule;
} Worker;
static LV2_Worker_Status enqueue(WorkQueue* q,uint32_t size,const void* data) {
    if (size>WORK_BYTES) return LV2_WORKER_ERR_NO_SPACE;
    if (size && !data) return LV2_WORKER_ERR_UNKNOWN;
    unsigned w=atomic_load_explicit(&q->write,memory_order_relaxed);
    unsigned r=atomic_load_explicit(&q->read,memory_order_acquire);
    if (w-r>=WORK_SLOTS) return LV2_WORKER_ERR_NO_SPACE;
    WorkMessage* m=&q->slots[w%WORK_SLOTS];m->size=size;
    if (size) memcpy(m->data,data,size);
    atomic_store_explicit(&q->write,w+1,memory_order_release);
    return LV2_WORKER_SUCCESS;
}
static LV2_Worker_Status schedule_work(void* handle,uint32_t size,const void* data) {
    Worker* w=handle;
    if (atomic_load_explicit(&w->stopping,memory_order_acquire)) return LV2_WORKER_ERR_UNKNOWN;
    return enqueue(&w->requests,size,data);
}
static LV2_Worker_Status respond_work(void* handle,uint32_t size,const void* data) {
    return enqueue(&((Worker*)handle)->responses,size,data);
}
static void worker_responses(Worker* w) {
    unsigned r=atomic_load_explicit(&w->responses.read,memory_order_relaxed);
    // Snapshot bounds this cycle even when work_response schedules more work.
    unsigned end=atomic_load_explicit(&w->responses.write,memory_order_acquire);
    while (r!=end) {
        WorkMessage* m=&w->responses.slots[r%WORK_SLOTS];
        if (w->interface->work_response(lilv_instance_get_handle(w->instance),m->size,m->size?m->data:NULL)!=LV2_WORKER_SUCCESS)
            atomic_store_explicit(&w->failed,1,memory_order_release);
        atomic_store_explicit(&w->responses.read,++r,memory_order_release);
    }
}
static void* worker_main(void* raw) {
    Worker* w=raw;
    for (;;) {
        unsigned r=atomic_load_explicit(&w->requests.read,memory_order_relaxed);
        unsigned end=atomic_load_explicit(&w->requests.write,memory_order_acquire);
        if (r==end) {
            if (atomic_load_explicit(&w->stopping,memory_order_acquire)) break;
            const struct timespec pause={0,1000000};nanosleep(&pause,NULL);continue;
        }
        WorkMessage* m=&w->requests.slots[r%WORK_SLOTS];
        if (w->interface->work(lilv_instance_get_handle(w->instance),respond_work,w,m->size,m->size?m->data:NULL)!=LV2_WORKER_SUCCESS)
            atomic_store_explicit(&w->failed,1,memory_order_release);
        atomic_store_explicit(&w->requests.read,r+1,memory_order_release);
    }
    atomic_store_explicit(&w->finished,1,memory_order_release);
    return NULL;
}
static Worker* worker_new(void) {
    Worker* w=calloc(1,sizeof(Worker));if (!w) return NULL;
    atomic_init(&w->requests.read,0);atomic_init(&w->requests.write,0);
    atomic_init(&w->responses.read,0);atomic_init(&w->responses.write,0);
    atomic_init(&w->stopping,0);atomic_init(&w->failed,0);atomic_init(&w->finished,0);
    if (!atomic_is_lock_free(&w->requests.read)) {free(w);return NULL;}
    w->schedule=(LV2_Worker_Schedule){w,schedule_work};return w;
}
static void worker_stop(Worker* w) {
    if (!w) return;
    atomic_store_explicit(&w->stopping,1,memory_order_release);
    // Shutdown is non-real-time. Drain all accepted work before freeing the
    // instance, then deliver every accepted response on the original owner.
    if (w->started) {
        while (!atomic_load_explicit(&w->finished,memory_order_acquire)) {
            worker_responses(w);
            const struct timespec pause={0,1000000};nanosleep(&pause,NULL);
        }
        pthread_join(w->thread,NULL);worker_responses(w);w->started=0;
    }
}
static int wants_worker(LilvWorld* world,const LilvPlugin* p) {
    LilvNode* schedule=lilv_new_uri(world,LV2_WORKER__schedule);
    LilvNode* interface=lilv_new_uri(world,LV2_WORKER__interface);
    int result=lilv_plugin_has_feature(p,schedule)||lilv_plugin_has_extension_data(p,interface);
    lilv_node_free(schedule);lilv_node_free(interface);return result;
}
typedef struct {
    LilvInstance* instance;
    int active;
    uint32_t frames, ports, count, ins, outs;
    uint32_t input[2], output[2];
    float control[MAX_PORTS];
    float* audio[MAX_PORTS];
    LV2_Atom_Sequence* atoms[MAX_PORTS];
    LV2_Atom_Sequence* pending[MAX_PORTS];
    int atom_input[MAX_PORTS];
    LV2_URID sequence_type, chunk_type, frame_time;
    uint32_t atom_count;
    pthread_mutex_t urid_lock;
    char uris[MAX_URIS][256];
    LV2_URID_Map map;
    LV2_URID_Unmap unmap;
    int32_t block_size;
    float sample_rate;
    LV2_Options_Option options[5];
    Worker* worker;
    LV2_Feature features[7];
    const LV2_Feature* feature_ptrs[8];
    uint32_t base_features;
} Host;
static LV2_URID map_uri(void* handle,const char* uri) {
    Host* h=handle;if (!uri || strlen(uri)>=256) return 0;
    pthread_mutex_lock(&h->urid_lock);
    uint32_t result=0;
    for (uint32_t i=0;i<h->count;i++) if (!strcmp(h->uris[i],uri)) {result=i+1;break;}
    if (!result && h->count<MAX_URIS) {strcpy(h->uris[h->count++],uri);result=h->count;}
    pthread_mutex_unlock(&h->urid_lock);return result;
}
static const char* unmap_uri(void* handle,LV2_URID id) {
    Host* h=handle;pthread_mutex_lock(&h->urid_lock);
    const char* result=(id && id<=h->count)?h->uris[id-1]:NULL;
    pthread_mutex_unlock(&h->urid_lock);return result;
}
void ox_lv2_free(void* raw) {
    Host* h=raw;if (!h) return;
    worker_stop(h->worker);
    if (h->instance) {if (h->active) lilv_instance_deactivate(h->instance);lilv_instance_free(h->instance);}
    for (uint32_t i=0;i<h->ports;i++) {free(h->audio[i]);free(h->atoms[i]);free(h->pending[i]);}
    pthread_mutex_destroy(&h->urid_lock);free(h->worker);free(h);
}
void* ox_lv2_new(void* world,const LilvPlugin* p,double rate,uint32_t frames) {
    if (!isfinite(rate)||rate<8000||rate>192000||!frames||frames>2048) {fail("Require block size 1–2048 and rate 8000–192000");return NULL;}
    // USB interfaces commonly run 48-frame periods; powerOf2BlockLength is only
    // offered, and only plugins needing it refused, when the block is not one.
    const int power_of_two=!(frames&(frames-1));
    if (!features_ok(world,p,power_of_two)) return NULL;
    uint32_t ports=lilv_plugin_get_num_ports(p);
    if (!ports||ports>MAX_PORTS) {fail("Port count outside 1–128");return NULL;}
    Host* h=calloc(1,sizeof(Host));if (!h) {fail("Host allocation failed");return NULL;}
    if (pthread_mutex_init(&h->urid_lock,NULL)) {free(h);fail("URID mutex failed");return NULL;}
    h->frames=frames;h->ports=ports;h->block_size=(int32_t)frames;h->sample_rate=(float)rate;
    h->map=(LV2_URID_Map){h,map_uri};h->unmap=(LV2_URID_Unmap){h,unmap_uri};
    const char* keys[]={LV2_BUF_SIZE__minBlockLength,LV2_BUF_SIZE__maxBlockLength,LV2_BUF_SIZE__nominalBlockLength,LV2_PARAMETERS__sampleRate};
    for (int i=0;i<4;i++) h->options[i]=(LV2_Options_Option){LV2_OPTIONS_INSTANCE,0,map_uri(h,keys[i]),sizeof(int32_t),map_uri(h,i==3?LV2_ATOM__Float:LV2_ATOM__Int),i==3?(void*)&h->sample_rate:(void*)&h->block_size};
    h->features[0]=(LV2_Feature){LV2_URID__map,&h->map};h->features[1]=(LV2_Feature){LV2_URID__unmap,&h->unmap};
    h->features[2]=(LV2_Feature){LV2_OPTIONS__options,h->options};
    h->features[3]=(LV2_Feature){LV2_BUF_SIZE__boundedBlockLength,NULL};
    h->features[4]=(LV2_Feature){LV2_BUF_SIZE__fixedBlockLength,NULL};
    h->features[5]=(LV2_Feature){LV2_BUF_SIZE__powerOf2BlockLength,NULL};
    // Pointer list stays NULL-terminated and dense; slot 5 only for power-of-two blocks.
    uint32_t listed=0;
    for (int i=0;i<6;i++) if (i!=5 || power_of_two) h->feature_ptrs[listed++]=&h->features[i];
    h->base_features=listed;
    if (wants_worker(world,p)) {
        h->worker=worker_new();
        if (!h->worker) {fail("Worker queue allocation/lock-free atomics unavailable");goto failed;}
        h->features[6]=(LV2_Feature){LV2_WORKER__schedule,&h->worker->schedule};
        h->feature_ptrs[listed]=&h->features[6];
    }
    uint32_t latency_ports=0;
    for (uint32_t i=0;i<ports;i++) {
        float d,lo,hi;int flags=ox_lv2_port(world,p,i,&d,&lo,&hi);
        int classes=!!(flags&1)+!!(flags&2)+!!(flags&512);
        if (classes!=1 || (flags&1024)) {fail("Unsupported port class or Atom buffer requirements");goto failed;}
        if ((flags&12)!=4 && (flags&12)!=8) {fail("Ambiguous port direction");goto failed;}
        if ((flags&256) && ((flags&15)!=10 || ++latency_ports>1)) {fail("Latency needs one output control port");goto failed;}
        if (flags&1) {
            h->audio[i]=calloc(frames,sizeof(float));if (!h->audio[i]) {fail("Audio buffer allocation failed");goto failed;}
            if (flags&4) {if (h->ins>=2) {fail("Too many input channels");goto failed;}h->input[h->ins++]=i;}
            else {if (h->outs>=2) {fail("Too many output channels");goto failed;}h->output[h->outs++]=i;}
        } else if (flags&512) {
            h->atoms[i]=calloc(1,ATOM_BYTES);if (!h->atoms[i]) {fail("Atom buffer allocation failed");goto failed;}
            h->atom_count++;h->atom_input[i]=!!(flags&4);
            if (h->atom_input[i]) {
                h->pending[i]=calloc(1,ATOM_BYTES);if (!h->pending[i]) {fail("Atom queue allocation failed");goto failed;}
                h->pending[i]->atom.size=sizeof(LV2_Atom_Sequence_Body);
            }
        } else if (flags&256) {
            // Never mistake an unwritten output for zero latency.
            h->control[i]=NAN;
        } else if (flags&4) {
            if (flags&64) {d*=rate;lo*=rate;hi*=rate;}
            if (!isfinite(d)||!isfinite(lo)||!isfinite(hi)||lo>=hi||d<lo||d>hi) {fail("Input control needs finite bounded range/default");goto failed;}
            h->control[i]=d;
        }
    }
    if (h->ins!=h->outs || (h->ins!=1 && h->ins!=2)) {fail("Require mono/mono or stereo/stereo audio ports");goto failed;}
    h->sequence_type=map_uri(h,LV2_ATOM__Sequence);h->chunk_type=map_uri(h,LV2_ATOM__Chunk);h->frame_time=map_uri(h,LV2_UNITS__frame);
    h->instance=lilv_plugin_instantiate(p,rate,h->feature_ptrs);
    if (!h->instance) {fail("Plugin instantiate rejected supplied features");goto failed;}
    for (uint32_t i=0;i<ports;i++) lilv_instance_connect_port(h->instance,i,h->audio[i]?(void*)h->audio[i]:h->atoms[i]?(void*)h->atoms[i]:&h->control[i]);
    if (h->worker) {
        Worker* w=h->worker;w->instance=h->instance;
        w->interface=lilv_instance_get_extension_data(h->instance,LV2_WORKER__interface);
        if (!w->interface || !w->interface->work || !w->interface->work_response) {fail("Missing LV2 worker callbacks");goto failed;}
        if (pthread_create(&w->thread,NULL,worker_main,w)) {fail("Worker thread creation failed");goto failed;}
        w->started=1;
    }
    lilv_instance_activate(h->instance);h->active=1;return h;
failed: ox_lv2_free(h);return NULL;
}
// Core LV2 run(0) updates instant control outputs without consuming audio.
// Called only during latency preparation or a control transaction, never discovery.
static int valid_sequence(Host* h,const LV2_Atom_Sequence* seq,uint32_t frames) {
    if (seq->atom.type==0 && seq->atom.size==0) return 1;
    // An untouched Chunk is empty, not plugin-generated event data.
    if (seq->atom.type==h->chunk_type && seq->atom.size==ATOM_BYTES-sizeof(LV2_Atom)) return 1;
    if (seq->atom.type!=h->sequence_type || seq->atom.size<sizeof(seq->body) || seq->atom.size>ATOM_BYTES-sizeof(LV2_Atom)
        || (seq->body.unit && seq->body.unit!=h->frame_time)) {
        snprintf(error,sizeof(error),"Invalid Atom sequence header: type=%u expected=%u size=%u unit=%u (%s)",seq->atom.type,h->sequence_type,seq->atom.size,seq->body.unit,unmap_uri(h,seq->body.unit)?unmap_uri(h,seq->body.unit):"unknown");return 0;
    }
    uint32_t offset=sizeof(seq->body);int64_t previous=0;
    while (offset<seq->atom.size) {
        uint32_t remaining=seq->atom.size-offset;
        if (remaining<sizeof(LV2_Atom_Event)) {fail("Truncated Atom event header");return 0;}
        const LV2_Atom_Event* e=(const LV2_Atom_Event*)((const unsigned char*)&seq->body+offset);
        if (!e->body.type || e->body.size>remaining-sizeof(*e) || e->time.frames<previous || e->time.frames<0
            || (frames?e->time.frames>=frames:e->time.frames!=0)) {
            snprintf(error,sizeof(error),"Invalid Atom event: type=%u size=%u available=%u frame=%lld previous=%lld frames=%u",e->body.type,e->body.size,remaining,(long long)e->time.frames,(long long)previous,frames);return 0;
        }
        uint32_t size=lv2_atom_pad_size(sizeof(*e)+e->body.size);
        if (size>remaining) {fail("Truncated Atom event padding");return 0;}
        previous=e->time.frames;offset+=size;
    }
    return offset==seq->atom.size;
}
static int run_cycle(Host* h,uint32_t frames) {
    if (h->atom_count) for (uint32_t i=0;i<h->ports;i++) if (h->atoms[i]) {
        LV2_Atom_Sequence* seq=h->atoms[i];
        if (h->atom_input[i]) {
            seq->atom=(LV2_Atom){sizeof(seq->body),h->sequence_type};seq->body=(LV2_Atom_Sequence_Body){0,0};
            // Latency/control run(0) must not consume queued timed events.
            if (frames) {
                memcpy(&seq->body,&h->pending[i]->body,h->pending[i]->atom.size);
                seq->atom.size=h->pending[i]->atom.size;seq->body.pad=0;
                h->pending[i]->atom.size=sizeof(seq->body);h->pending[i]->body.pad=0;
            }
        } else seq->atom=(LV2_Atom){ATOM_BYTES-sizeof(LV2_Atom),h->chunk_type};
    }
    lilv_instance_run(h->instance,frames);
    if (h->worker) {
        worker_responses(h->worker);
        if (h->worker->interface->end_run && h->worker->interface->end_run(lilv_instance_get_handle(h->instance))!=LV2_WORKER_SUCCESS)
            atomic_store_explicit(&h->worker->failed,1,memory_order_release);
    }
    if (h->atom_count) for (uint32_t i=0;i<h->ports;i++)
        if (h->atoms[i] && !h->atom_input[i] && !valid_sequence(h,h->atoms[i],frames)) return -1;
    return h->worker && atomic_load_explicit(&h->worker->failed,memory_order_acquire)?fail("LV2 worker callback failed"):0;
}
int ox_lv2_refresh_outputs(void* raw) {
    Host* h=raw;return run_cycle(h,0);
}
// Rust validates port kind/range; every call is serialized on the instance owner.
void ox_lv2_set(void* raw,uint32_t port,float value) {Host* h=raw;h->control[port]=value;}
float ox_lv2_get(void* raw,uint32_t port) {Host* h=raw;return h->control[port];}
int ox_lv2_run(void* raw,float* left,float* right,uint32_t frames) {
    Host* h=raw;if (frames!=h->frames) return fail("Block length differs from instantiate options");
    memcpy(h->audio[h->input[0]],left,frames*sizeof(float));
    if (h->ins==2) memcpy(h->audio[h->input[1]],right,frames*sizeof(float));
    if (run_cycle(h,frames)) return -1;
    for (uint32_t n=0;n<frames;n++) {
        left[n]=h->audio[h->output[0]][n];
        if (h->outs==2) right[n]=h->audio[h->output[1]][n];
        if (!isfinite(left[n]) || (h->outs==2 && !isfinite(right[n]))) return fail("Nonfinite plugin output");
    }
    return 0;
}

// Owner-thread APIs used between process calls. URIDs are instance-local and
// must never be persisted or reused with a different instance.
uint32_t ox_lv2_map(void* raw,const char* uri) {return map_uri(raw,uri);}
const char* ox_lv2_unmap(void* raw,uint32_t id) {return unmap_uri(raw,id);}
int ox_lv2_atom_push(void* raw,uint32_t port,uint32_t frame,uint32_t type,uint32_t size,const void* body) {
    Host* h=raw;
    if (port>=h->ports || !h->pending[port] || frame>=h->frames || !type || size>ATOM_BYTES || (size && !body)) return fail("Invalid Atom input");
    LV2_Atom_Sequence* seq=h->pending[port];
    uint32_t total=lv2_atom_pad_size(sizeof(LV2_Atom_Event)+size);
    if (total>ATOM_BYTES-sizeof(LV2_Atom)-seq->atom.size) return fail("Atom input buffer full");
    if (seq->atom.size>sizeof(seq->body) && frame<seq->body.pad) return fail("Atom events must be ordered by frame");
    LV2_Atom_Event* e=(LV2_Atom_Event*)((unsigned char*)&seq->body+seq->atom.size);
    memset(e,0,total);e->time.frames=frame;e->body=(LV2_Atom){size,type};
    if (size) memcpy(e+1,body,size);
    seq->atom.size+=total;
    // Pending-only ordering cursor; zeroed before copying to the plugin.
    seq->body.pad=frame;return 0;
}
int ox_lv2_atom_event(void* raw,uint32_t port,uint32_t index,uint32_t* frame,uint32_t* type,uint32_t* size,const void** body) {
    Host* h=raw;
    if (port>=h->ports || !h->atoms[port] || h->atom_input[port]) return fail("Not an Atom output");
    const LV2_Atom_Sequence* seq=h->atoms[port];
    if (!valid_sequence(h,seq,h->frames)) return -1;
    if (seq->atom.type!=h->sequence_type) return 0;
    uint32_t offset=sizeof(seq->body),n=0;
    while (offset<seq->atom.size) {
        const LV2_Atom_Event* e=(const LV2_Atom_Event*)((const unsigned char*)&seq->body+offset);
        if (n++==index) {*frame=(uint32_t)e->time.frames;*type=e->body.type;*size=e->body.size;*body=e+1;return 1;}
        offset+=lv2_atom_pad_size(sizeof(*e)+e->body.size);
    }
    return 0;
}

// State callbacks run on the owner outside audio processing. Paths are explicit
// caller-approved mappings; no ambient filesystem path is serialized or resolved.
typedef struct {const char* absolute;const char* abstract;} StatePath;
typedef struct {Host* host;const StatePath* paths;uint32_t count;int failed;} StateContext;
static char* state_abstract(void* raw,const char* path) {
    StateContext* c=raw;
    if(path && !*path)return strdup("");
    for(uint32_t i=0;path && i<c->count;i++)if(!strcmp(path,c->paths[i].absolute))return strdup(c->paths[i].abstract);
    c->failed=1;return NULL;
}
static char* state_absolute(void* raw,const char* path) {
    StateContext* c=raw;
    if(path && !*path)return strdup("");
    for(uint32_t i=0;path && i<c->count;i++)if(!strcmp(path,c->paths[i].abstract))return strdup(c->paths[i].absolute);
    c->failed=1;return NULL;
}
static void state_free_path(void* handle,char* path) {(void)handle;free(path);}
static LV2_Worker_Status state_respond(void* raw,uint32_t size,const void* data) {
    StateContext* c=raw;Worker* w=c->host->worker;
    LV2_Worker_Status status=w->interface->work_response(lilv_instance_get_handle(c->host->instance),size,data);
    if(status!=LV2_WORKER_SUCCESS)c->failed=1;
    return status;
}
static LV2_Worker_Status state_schedule(void* raw,uint32_t size,const void* data) {
    StateContext* c=raw;Worker* w=c->host->worker;
    LV2_Worker_Status status=w->interface->work(lilv_instance_get_handle(c->host->instance),state_respond,c,size,data);
    if(status!=LV2_WORKER_SUCCESS)c->failed=1;
    return status;
}
int ox_lv2_has_state(void* raw) {
    Host* h=raw;const LV2_State_Interface* state=lilv_instance_get_extension_data(h->instance,LV2_STATE__interface);
    return state && state->save && state->restore;
}
int ox_lv2_state(void* raw,int restore,LV2_State_Store_Function store,LV2_State_Retrieve_Function retrieve,void* data,const StatePath* paths,uint32_t count) {
    Host* h=raw;
    const LV2_State_Interface* state=lilv_instance_get_extension_data(h->instance,LV2_STATE__interface);
    if(!state || !state->save || !state->restore)return fail("Plugin has no complete state interface");
    worker_stop(h->worker);
    if(h->worker && atomic_load_explicit(&h->worker->failed,memory_order_acquire))return fail("Cannot capture or restore failed worker state");
    StateContext context={h,paths,count,0};
    LV2_State_Map_Path map={&context,state_abstract,state_absolute};
    LV2_State_Free_Path free_path={&context,state_free_path};
    LV2_Worker_Schedule synchronous={&context,state_schedule};
    LV2_Feature map_feature={LV2_STATE__mapPath,&map},free_feature={LV2_STATE__freePath,&free_path},worker_feature={LV2_WORKER__schedule,&synchronous};
    const LV2_Feature* features[10]={0};
    unsigned n=0;
    for(unsigned i=0;i<h->base_features;i++)features[n++]=h->feature_ptrs[i];
    features[n++]=&map_feature;features[n++]=&free_feature;if(h->worker)features[n++]=&worker_feature;
    // Restore is instantiation-class: no processing or background work overlaps it.
    if(restore && h->active) {lilv_instance_deactivate(h->instance);h->active=0;}
    LV2_State_Status status=restore
        ?state->restore(lilv_instance_get_handle(h->instance),retrieve,data,LV2_STATE_IS_POD|LV2_STATE_IS_PORTABLE,features)
        :state->save(lilv_instance_get_handle(h->instance),store,data,LV2_STATE_IS_POD|LV2_STATE_IS_PORTABLE,features);
    if(status!=LV2_STATE_SUCCESS || context.failed)return fail("LV2 state callback or path mapping failed");
    if(restore) {
        for(uint32_t i=0;i<h->ports;i++) {
            if(h->pending[i]) {h->pending[i]->atom.size=sizeof(LV2_Atom_Sequence_Body);h->pending[i]->body.pad=0;}
            if(h->atoms[i])h->atoms[i]->atom=(LV2_Atom){0,0};
        }
        lilv_instance_activate(h->instance);h->active=1;
    }
    if(h->worker) {
        Worker* w=h->worker;
        atomic_store_explicit(&w->stopping,0,memory_order_release);atomic_store_explicit(&w->finished,0,memory_order_release);
        if(pthread_create(&w->thread,NULL,worker_main,w))return fail("Worker restart after state operation failed");
        w->started=1;
    }
    return 0;
}
