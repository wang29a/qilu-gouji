struct Vertex {
    @builtin(position) pos: vec4f,
    @location(0) uv: vec2f,
    @location(1) color: vec4f,
    @location(2) shape: vec3f,
    @location(3) @interpolate(flat) layer: u32,
}
@group(0) @binding(0) var tex: texture_2d_array<f32>;
@group(0) @binding(1) var linear_sampler: sampler;
@vertex fn vertex(@builtin(vertex_index) i:u32, @location(0) center_size:vec4f,
    @location(1) rotation_scale:vec4f, @location(2) tint:vec4f, @location(3) radius:f32,
    @location(4) layer:u32)->Vertex {
    let uv=vec2f(f32(i&1u),f32(i>>1u));
    let p=(uv-0.5)*center_size.zw;
    let r=rotation_scale.xy;
    let rot=vec2f(r.x*p.x-r.y*p.y,r.y*p.x+r.x*p.y);
    let pos=(rot+center_size.xy)*rotation_scale.zw+vec2f(-1.,1.);
    return Vertex(vec4f(pos,0.,1.),uv,tint,vec3f(center_size.zw,radius),layer);
}
@fragment fn fragment(v:Vertex)->@location(0) vec4f {
    if v.shape.z < 0.0 {
        return textureSampleLevel(tex,linear_sampler,v.uv,v.layer,0.)*v.color;
    }
    let half_size=0.5*v.shape.xy;
    let r=min(v.shape.z,min(half_size.x,half_size.y));
    let q=abs(v.uv-0.5)*v.shape.xy-half_size+r;
    let dist=length(max(q,vec2f(0.)))+min(max(q.x,q.y),0.)-r;
    return v.color*clamp(0.5-dist,0.,1.);
}
